use std::{env, path::PathBuf, process::Command};

fn main() {
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        println!("cargo:rerun-if-changed=java/ManagedShutdown.java");
        println!("cargo:rerun-if-env-changed=JAVA_HOME");
        let compiler = env::var_os("JAVA_HOME")
            .map(|home| {
                PathBuf::from(home).join("bin").join(if cfg!(windows) {
                    "javac.exe"
                } else {
                    "javac"
                })
            })
            .filter(|p| p.is_file())
            .unwrap_or_else(|| PathBuf::from("javac"));
        let status = Command::new(compiler)
            .args([
                "--release",
                "17",
                "-proc:none",
                "-g:none",
                "-encoding",
                "UTF-8",
                "-d",
            ])
            .arg(env::var_os("OUT_DIR").unwrap())
            .arg("java/ManagedShutdown.java")
            .status()
            .expect(
                "Building Windows Desktop requires a JDK 17 or newer (JAVA_HOME or javac on PATH)",
            );
        assert!(
            status.success(),
            "Could not compile the managed shutdown launcher"
        );
    }
    tauri_build::build()
}
