//! A partial payload is only returned to the opted-in device queue. The
//! renderer verifies ownership again before requesting the rest of the file.
use crate::{DownloadedPage, MAX_PAGE_DOWNLOAD_BYTES};
use reqwest::{header, Client, Response, StatusCode, Url};

const INCOMPLETE: &str = "The image was interrupted. Retry this chapter.";
const TOO_LARGE: &str = "A page exceeds Yomikura's 32 MB safety limit.";

#[derive(serde::Serialize, serde::Deserialize, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
pub(crate) struct Tail {
    offset: u64,
    total: u64,
    tag: String,
}

fn strong(tag: &str) -> bool {
    (3..=256).contains(&tag.len())
        && tag.starts_with('"')
        && tag.ends_with('"')
        && tag.as_bytes()[1..tag.len() - 1]
            .iter()
            .all(|&x| x == 33 || (35..=126).contains(&x))
}

fn one<'a>(headers: &'a header::HeaderMap, key: header::HeaderName) -> Option<&'a str> {
    let mut values = headers.get_all(key).iter();
    let first = values.next()?.to_str().ok()?;
    values.next().is_none().then_some(first)
}

impl Tail {
    fn valid(&self) -> bool {
        self.offset > 0
            && self.offset < self.total
            && self.total <= MAX_PAGE_DOWNLOAD_BYTES
            && strong(&self.tag)
    }
    fn verify(&self, headers: &header::HeaderMap) -> bool {
        let expected = format!("bytes {}-{}/{}", self.offset, self.total - 1, self.total);
        one(headers, header::CONTENT_RANGE) == Some(expected.as_str())
            && one(headers, header::CONTENT_TYPE).is_some_and(|s| s.starts_with("image/"))
            && one(headers, header::ETAG) == Some(self.tag.as_str())
            && !headers.contains_key(header::CONTENT_ENCODING)
            && one(headers, header::CONTENT_LENGTH).and_then(|s| s.parse::<u64>().ok())
                == Some(self.total - self.offset)
    }
}

pub(crate) async fn request(
    client: &Client,
    url: Url,
    allow_partial: bool,
    resume: Option<Tail>,
) -> Result<DownloadedPage, String> {
    let mut get = client.get(url).header(header::ACCEPT_ENCODING, "identity");
    if let Some(tail) = &resume {
        if !tail.valid() || allow_partial {
            return Err(INCOMPLETE.into());
        }
        get = get
            .header(header::RANGE, format!("bytes={}-", tail.offset))
            .header(header::IF_RANGE, tail.tag.as_str());
    }
    let response = get
        .send()
        .await
        .map_err(|_| "Could not fetch the page from Suwayomi.")?;
    read(response, allow_partial, resume.as_ref()).await
}

async fn read(
    mut response: Response,
    allow_partial: bool,
    resume: Option<&Tail>,
) -> Result<DownloadedPage, String> {
    let h = response.headers();
    let appended = match response.status() {
        StatusCode::OK if !h.contains_key(header::CONTENT_RANGE) => false,
        StatusCode::PARTIAL_CONTENT if resume.is_some_and(|tail| tail.verify(h)) => true,
        status => {
            return Err(format!(
                "Suwayomi returned HTTP {status} while fetching a page."
            ))
        }
    };
    // A full replacement can change size only if it no longer claims to
    // represent precisely the same bytes as the interrupted response.
    let unchanged_total = resume
        .filter(|tail| !appended && one(h, header::ETAG) == Some(tail.tag.as_str()))
        .map(|tail| tail.total);
    let length = response.content_length();
    if length.is_some_and(|size| size > MAX_PAGE_DOWNLOAD_BYTES) {
        return Err(TOO_LARGE.into());
    }
    let content_type = one(h, header::CONTENT_TYPE)
        .unwrap_or("image/jpeg")
        .to_owned();
    let proof = if allow_partial
        && !h.contains_key(header::CONTENT_ENCODING)
        && one(h, header::ACCEPT_RANGES).is_some_and(|s| s.eq_ignore_ascii_case("bytes"))
        && one(h, header::CONTENT_TYPE).is_some_and(|s| s.starts_with("image/"))
    {
        one(h, header::ETAG)
            .filter(|s| strong(s))
            .map(str::to_owned)
    } else {
        None
    };
    let mut bytes = Vec::new();
    let mut interrupted = false;
    loop {
        match response.chunk().await {
            Ok(Some(chunk)) => {
                if bytes.len() + chunk.len() > MAX_PAGE_DOWNLOAD_BYTES as usize {
                    return Err(TOO_LARGE.into());
                }
                bytes.extend_from_slice(&chunk);
            }
            Ok(None) => break,
            Err(_) => {
                interrupted = true;
                break;
            }
        }
    }
    let offset = bytes.len() as u64;
    if unchanged_total.is_some_and(|total| total != offset) {
        return Err(INCOMPLETE.into());
    }
    let partial = if interrupted || length.is_some_and(|n| n != offset) {
        let tail = Tail {
            offset,
            total: length.ok_or(INCOMPLETE)?,
            tag: proof.ok_or(INCOMPLETE)?,
        };
        if !tail.valid() {
            return Err(INCOMPLETE.into());
        }
        Some(tail)
    } else {
        None
    };
    Ok(DownloadedPage {
        content_type,
        bytes,
        partial,
        appended,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::TcpListener,
        time::Duration,
    };

    fn get(
        status: &str,
        headers: &str,
        body: &str,
        allow: bool,
        resume: Option<Tail>,
    ) -> (Result<DownloadedPage, String>, String) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let reply = format!("HTTP/1.1 {status}\r\nConnection: close\r\n{headers}\r\n\r\n{body}");
        let peer = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            let mut request = Vec::new();
            let mut buf = [0; 512];
            while !request.ends_with(b"\r\n\r\n") {
                let n = stream.read(&mut buf).unwrap();
                assert!(n > 0);
                request.extend_from_slice(&buf[..n]);
            }
            stream.write_all(reply.as_bytes()).unwrap();
            String::from_utf8(request).unwrap()
        });
        let result = tauri::async_runtime::block_on(async {
            let client = Client::builder()
                .no_proxy()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(3))
                .build()
                .unwrap();
            request(
                &client,
                Url::parse(&format!("http://{addr}/image")).unwrap(),
                allow,
                resume,
            )
            .await
        });
        (result, peer.join().unwrap())
    }

    const INITIAL: &str = "Content-Type: image/png\r\nContent-Length: 8\r\nAccept-Ranges: bytes\r\nETag: \"edition1\"";
    const PART: &str = "Content-Type: image/png\r\nContent-Length: 5\r\nContent-Range: bytes 3-7/8\r\nETag: \"edition1\"";
    fn tail() -> Tail {
        Tail {
            total: 8,
            offset: 3,
            tag: "\"edition1\"".into(),
        }
    }

    #[test]
    fn interrupted_body_can_request_only_the_exact_remainder() {
        let first = get("200 OK", INITIAL, "abc", true, None).0.unwrap();
        assert_eq!(first.partial, Some(tail()));
        assert_eq!(first.bytes, b"abc");
        let (result, headers) = get("206 Partial Content", PART, "defgh", false, first.partial);
        let second = result.unwrap();
        assert!(
            headers.contains("range: bytes=3-\r\n")
                && headers.contains("if-range: \"edition1\"\r\n")
        );
        assert!(second.appended && second.partial.is_none());
        assert_eq!([first.bytes, second.bytes].concat(), b"abcdefgh");
        let replaced = get(
            "200 OK",
            "Content-Length: 4\r\nETag: \"edition2\"",
            "full",
            false,
            Some(tail()),
        )
        .0
        .unwrap();
        assert!(!replaced.appended && replaced.partial.is_none());
        assert_eq!(replaced.bytes, b"full");
    }

    #[test]
    fn full_response_with_original_validator_must_retain_the_size() {
        for h in [
            "Content-Length: 3\r\nETag: \"edition1\"",
            "ETag: \"edition1\"",
        ] {
            assert!(get("200 OK", h, "abc", false, Some(tail())).0.is_err());
        }
        let page = get("200 OK", INITIAL, "abcdefgh", false, Some(tail()))
            .0
            .unwrap();
        assert!(!page.appended);
        assert_eq!(page.bytes, b"abcdefgh");
    }

    #[test]
    fn rejects_mismatched_truncated_encoded_and_unsolicited_ranges() {
        for h in [
            PART.replace("Content-Type: image/png\r\n", ""),
            PART.replace("image/png", "text/html"),
            PART.replace("3-7/8", "2-6/8"),
            PART.replace("3-7/8", "3-7/9"),
            PART.replace("edition1", "edition2"),
            PART.replace("ETag: ", "ETag: W/"),
            format!("{PART}\r\nContent-Type: image/jpeg"),
            format!("{PART}\r\nContent-Encoding: gzip"),
            format!("{PART}\r\nETag: \"other\""),
        ] {
            assert!(
                get("206 Partial Content", &h, "defgh", false, Some(tail()))
                    .0
                    .is_err(),
                "{h}"
            );
        }
        assert!(get("206 Partial Content", PART, "def", false, Some(tail()))
            .0
            .is_err());
        assert!(get("206 Partial Content", PART, "defgh", true, None)
            .0
            .is_err());
        assert!(get("200 OK", INITIAL, "abc", false, None).0.is_err());
        assert!(get(
            "200 OK",
            &INITIAL.replace("ETag: ", "ETag: W/"),
            "abc",
            true,
            None
        )
        .0
        .is_err());
        assert!(get("200 OK", "Content-Length: 33554433", "a", true, None)
            .0
            .is_err());
    }

    #[test]
    fn validates_resume_input_before_connecting() {
        for tag in ["", "W/\"v1\"", "\"x\\\"y\"", "\"x\r\nfoo\"", "yesterday"] {
            assert!(!strong(tag));
        }
        for (offset, total) in [(0, 1), (6, 5), (2, 2), (2, MAX_PAGE_DOWNLOAD_BYTES + 1)] {
            assert!(!Tail {
                offset,
                total,
                ..tail()
            }
            .valid());
        }
    }
}
