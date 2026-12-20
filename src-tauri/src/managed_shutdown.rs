//! Private lifecycle for the stock Java server started by Windows Desktop.
//! Keep the pin, class path and launch files under host control. A parent pipe
//! never grants a WebView or another client authority to stop the JVM.
use crate::staged_copy::{verify_bytes, StagedCopy};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Cursor, Write},
    os::windows::fs::OpenOptionsExt,
    path::Path,
    process::{Child, Command, Stdio},
    time::{Duration, Instant},
};

const CLASS: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/yomikura/ManagedShutdown.class"));
const READ: u32 = 1;
const WRITE: u32 = 2;
const OPEN_REPARSE: u32 = 0x0020_0000;
const BACKUP_SEMANTICS: u32 = 0x0200_0000;

// Keep the JVM's working directory and both executable files pinned until exit.
pub(crate) struct LaunchFiles {
    _root: File,
    _directory: File,
    _server: Server,
    _launcher: File,
}

pub(crate) struct Server {
    path: std::path::PathBuf,
    _file: File,
}

impl Server {
    pub(crate) fn open(path: &Path) -> io::Result<Self> {
        let file = locked_file(path)?;
        if file.metadata()?.len() < crate::SUWAYOMI_JAR_MIN_BYTES
            || crate::sha256_reader(&file).map_err(io::Error::other)? != crate::SUWAYOMI_JAR_SHA256
        {
            return Err(io::Error::other(
                "The managed library engine could not be verified",
            ));
        }
        Ok(Self {
            path: fs::canonicalize(path)?,
            _file: file,
        })
    }
}

fn archive(server: &Path, root: &Path) -> io::Result<Vec<u8>> {
    let uri =
        tauri::Url::from_file_path(server).map_err(|_| io::Error::other("Invalid server path"))?;
    if uri.host().is_some() || !uri.as_str().is_ascii() {
        return Err(io::Error::other("A local server file is required"));
    }
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let options =
        zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    zip.start_file("META-INF/MANIFEST.MF", options)?;
    zip.write_all(b"Manifest-Version: 1.0\r\nMain-Class: yomikura.ManagedShutdown\r\n")?;
    // Manifest continuations have a leading space. Never interpolate raw paths.
    let path = if server == root.join(crate::SUWAYOMI_JAR_NAME) {
        format!("Class-Path: ../{}", crate::SUWAYOMI_JAR_NAME)
    } else {
        format!("Class-Path: {uri}")
    };
    for (i, chunk) in path.as_bytes().chunks(70).enumerate() {
        if i != 0 {
            zip.write_all(b" ")?;
        }
        zip.write_all(chunk)?;
        zip.write_all(b"\r\n")?;
    }
    zip.write_all(b"\r\n")?;
    zip.start_file("yomikura/ManagedShutdown.class", options)?;
    zip.write_all(CLASS)?;
    Ok(zip.finish()?.into_inner())
}

fn locked_file(path: &Path) -> io::Result<File> {
    let file = OpenOptions::new()
        .read(true)
        .share_mode(READ)
        .custom_flags(OPEN_REPARSE)
        .open(path)?;
    if !file.metadata()?.is_file()
        || !crate::managed_storage::ordinary_path(path, false).map_err(io::Error::other)?
    {
        return Err(io::Error::other("Expected an ordinary local file"));
    }
    Ok(file)
}

fn launcher(temp: &Path, bytes: &[u8]) -> io::Result<(String, File)> {
    let name = format!("yomikura-{:x}.jar", Sha256::digest(bytes));
    let path = temp.join(&name);
    if !path.try_exists()? {
        // The existing cache is never overwritten, including on a failed write.
        StagedCopy::from_bytes(temp, bytes)?.publish(&path)?;
    }
    let file = locked_file(&path)?;
    verify_bytes(&file, bytes)?;
    Ok((name, file))
}

fn lock_folder(path: &Path) -> io::Result<File> {
    let folder = OpenOptions::new()
        .access_mode(0)
        .share_mode(READ | WRITE)
        .custom_flags(BACKUP_SEMANTICS | OPEN_REPARSE)
        .open(path)?;
    if !crate::managed_storage::ordinary_path(path, true).map_err(io::Error::other)?
        || fs::canonicalize(path)? != path
    {
        return Err(io::Error::other("The managed library folder changed"));
    }
    Ok(folder)
}

pub(crate) fn prepare(cmd: &mut Command, root: &Path, server: Server) -> io::Result<LaunchFiles> {
    let root_guard = lock_folder(root)?;
    let temp = root.join("runtime-temp");
    let directory = lock_folder(&temp)?;
    let bytes = archive(&server.path, root)?;
    let (name, file) = launcher(&temp, &bytes)?;
    // Java caches its initial temporary directory before main. Use the
    // locked working directory for paths the Windows launcher cannot encode.
    let path = temp
        .to_str()
        .ok_or_else(|| io::Error::other("Invalid temp path"))?;
    let path = path.strip_prefix(r"\\?\").unwrap_or(path);
    cmd.arg(format!(
        "-Djava.io.tmpdir={}",
        if path.is_ascii() { path } else { "." }
    ));
    cmd.current_dir(&temp)
        .arg("-jar")
        .arg(name)
        .stdin(Stdio::piped());
    Ok(LaunchFiles {
        _root: root_guard,
        _directory: directory,
        _server: server,
        _launcher: file,
    })
}

// Closing the only writer requests normal JVM exit. Poll the owned handle,
// never a port or a PID file. A timeout does not authorize process termination.
pub(crate) fn stop(child: &mut Child, timeout: Duration) -> io::Result<()> {
    drop(child.stdin.take());
    let started = Instant::now();
    loop {
        if let Some(status) = child.try_wait()? {
            return if status.success() {
                Ok(())
            } else {
                Err(io::Error::other(format!(
                    "The library exited unexpectedly ({status})"
                )))
            };
        }
        if started.elapsed() >= timeout {
            return Err(io::Error::new(
                io::ErrorKind::TimedOut,
                "The library is still shutting down. Wait and try again.",
            ));
        }
        std::thread::sleep(Duration::from_millis(25));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{io::Read, os::windows::process::CommandExt, path::PathBuf};

    fn scratch() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("Yomikura-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        dir
    }

    #[test]
    fn manifest_preserves_one_local_path_and_locks_the_launcher() {
        let dir = scratch();
        let source = dir.join("長い名前 # 70% = something.jar");
        let bytes = archive(&source, &dir).unwrap();
        let mut zip = zip::ZipArchive::new(Cursor::new(&bytes)).unwrap();
        let mut manifest = String::new();
        zip.by_name("META-INF/MANIFEST.MF")
            .unwrap()
            .read_to_string(&mut manifest)
            .unwrap();
        assert!(manifest.lines().all(|line| line.len() <= 72));
        let folded = manifest.replace("\r\n ", "");
        let url = folded
            .lines()
            .find_map(|s| s.strip_prefix("Class-Path: "))
            .unwrap();
        assert!(!url.contains(' '));
        assert_eq!(
            tauri::Url::parse(url).unwrap().to_file_path().unwrap(),
            source
        );
        let (name, guard) = launcher(&dir, &bytes).unwrap();
        let saved = dir.join(name);
        assert!(OpenOptions::new().write(true).open(&saved).is_err());
        drop(guard);
        let modified = vec![0; bytes.len()];
        fs::write(&saved, &modified).unwrap();
        assert!(launcher(&dir, &bytes).is_err());
        assert_eq!(fs::read(&saved).unwrap(), modified);
        fs::remove_file(saved).unwrap();
        fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn timeout_preserves_ownership_and_a_later_wait_can_finish() {
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "tests::managed_listener_fixture",
                "--ignored",
                "--nocapture",
            ])
            .env("YOMIKURA_TEST_SLOW_STOP", "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .spawn()
            .unwrap();
        assert_eq!(
            stop(&mut child, Duration::ZERO).unwrap_err().kind(),
            io::ErrorKind::TimedOut
        );
        assert!(child.try_wait().unwrap().is_none());
        stop(&mut child, Duration::from_secs(5)).unwrap();
        assert!(child.wait().unwrap().success());
    }

    // Real stock server, isolated library, and three synthetic pages. Run only
    // with a local copy of the verified JAR. Keep the fixture for inspection.
    #[test]
    #[ignore = "needs YOMIKURA_TEST_JAR and YOMIKURA_TEST_JAVA_HOME"]
    fn stock_server_persists_the_last_acknowledgement_on_immediate_quit() {
        let jar = PathBuf::from(std::env::var_os("YOMIKURA_TEST_JAR").unwrap());
        assert!(crate::jar_looks_valid(&jar));
        let java = PathBuf::from(std::env::var_os("YOMIKURA_TEST_JAVA_HOME").unwrap())
            .join("bin/java.exe");
        assert!(crate::runtime_setup::compatible_java(&java));
        for name in ["Portable library", "本棚 50% # = library"] {
            exercise_restart(&java, &jar, name);
        }
    }

    fn exercise_restart(java: &Path, jar: &Path, name: &str) {
        let home = scratch();
        let root = home.join(name);
        let sentinel = home.join("unrelated.txt");
        fs::write(&sentinel, b"untouched").unwrap();
        let temp = root.join("runtime-temp");
        let pages = root.join("local/Fixture/Chapter 1");
        fs::create_dir_all(&pages).unwrap();
        fs::create_dir(&temp).unwrap();
        fs::create_dir(root.join("settings")).unwrap();
        fs::write(root.join("settings/migrations.xml"),r#"<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE properties SYSTEM "http://java.sun.com/dtd/properties.dtd"><properties><entry key="version">3</entry></properties>"#).unwrap();
        for i in 1..=3 {
            fs::write(
                pages.join(format!("{i}.png")),
                include_bytes!("../icons/32x32.png"),
            )
            .unwrap();
        }
        fs::copy(jar, root.join(crate::SUWAYOMI_JAR_NAME)).unwrap();
        let mut id = None;
        for attempt in 0..2 {
            let port = crate::get_available_port(None, &[]).unwrap();
            let mut command = Command::new(java);
            command
                .creation_flags(0x08000000)
                .args([
                    "-Xmx512m",
                    "-XX:ActiveProcessorCount=2",
                    "-Djava.awt.headless=true",
                ])
                .arg(format!("-Duser.home={}", home.display()));
            for value in [
                "ip=127.0.0.1",
                "webUIEnabled=false",
                "initialOpenInBrowserEnabled=false",
                "systemTrayEnabled=false",
                "kcefEnabled=false",
                "extensionRepos=[]",
                "globalUpdateInterval=0",
                &format!("port={port}"),
            ] {
                command.arg(format!("-Dsuwayomi.tachidesk.config.server.{value}"));
            }
            let log = File::create(home.join(format!("{attempt}.log"))).unwrap();
            command.stdout(log.try_clone().unwrap()).stderr(log);
            let _files = prepare(
                &mut command,
                &fs::canonicalize(&root).unwrap(),
                Server::open(&root.join(crate::SUWAYOMI_JAR_NAME)).unwrap(),
            )
            .unwrap();
            let temp_arg = if temp.to_str().unwrap().is_ascii() {
                format!("-Djava.io.tmpdir={}", temp.display())
            } else {
                "-Djava.io.tmpdir=.".to_owned()
            };
            assert!(command
                .get_args()
                .any(|arg| arg == std::ffi::OsStr::new(&temp_arg)));
            let mut child = command.spawn().unwrap();
            let ready = Instant::now();
            while crate::managed_listener::verify(port, child.id()).is_err() {
                assert!(
                    child.try_wait().unwrap().is_none()
                        && ready.elapsed() < Duration::from_secs(80),
                    "Check fixture log in {home:?}"
                );
                std::thread::sleep(Duration::from_millis(100));
            }
            assert!(
                temp.join("Tachidesk").is_dir(),
                "Server cache must stay in this library"
            );
            assert!(!root.join("Tachidesk").exists());
            let query = |doc: &str| {
                tauri::async_runtime::block_on(async {
                    crate::managed_listener::verify(port, child.id()).unwrap();
                    let bytes = reqwest::Client::builder()
                        .no_proxy()
                        .redirect(reqwest::redirect::Policy::none())
                        .timeout(Duration::from_secs(20))
                        .build()
                        .unwrap()
                        .post(format!("http://127.0.0.1:{port}/api/graphql"))
                        .header("content-type", "application/json")
                        .body(serde_json::json!({"query":doc}).to_string())
                        .send()
                        .await
                        .unwrap()
                        .error_for_status()
                        .unwrap()
                        .bytes()
                        .await
                        .unwrap();
                    let response: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
                    assert!(response["errors"].is_null(), "{response}");
                    response["data"].clone()
                })
            };
            let fields = "id isRead isBookmarked lastPageRead";
            let chapter = if let Some(saved) = id {
                query(&format!("{{chapter(id:{saved}){{{fields}}}}}"))["chapter"].clone()
            } else {
                let result = query(
                    r#"mutation{fetchSourceManga(input:{source:"0",page:1,type:SEARCH,query:"Fixture"}){mangas{id title}}}"#,
                );
                let book = result["fetchSourceManga"]["mangas"][0]["id"]
                    .as_i64()
                    .unwrap();
                let result = query(&format!(
                    "mutation{{fetchChapters(input:{{mangaId:{book}}}){{chapters{{id}}}}}}"
                ));
                let ch = result["fetchChapters"]["chapters"][0]["id"]
                    .as_i64()
                    .unwrap();
                let pages = query(&format!("mutation{{fetchChapterPages(input:{{chapterId:{ch}}}){{chapter{{pageCount}}}}}}"));
                assert_eq!(pages["fetchChapterPages"]["chapter"]["pageCount"], 3);
                id = Some(ch);
                query(&format!("mutation{{updateChapter(input:{{id:{ch},patch:{{isRead:false,isBookmarked:true,lastPageRead:1}}}}){{chapter{{{fields}}}}}}}"))["updateChapter"]["chapter"].clone()
            };
            let start = Instant::now();
            stop(&mut child, Duration::from_secs(10)).unwrap();
            println!(
                "Pass {attempt}, exit after {:?}, chapter {chapter}",
                start.elapsed()
            );
            assert!(
                root.join("database.mv.db").is_file(),
                "Database outside fixture"
            );
            assert_eq!(fs::read(&sentinel).unwrap(), b"untouched");
            assert!(crate::jar_looks_valid(&root.join(crate::SUWAYOMI_JAR_NAME)));
            assert_eq!(
                chapter,
                serde_json::json!({"id":id,"isRead":false,"isBookmarked":true,"lastPageRead":1})
            );
        }
    }
}
