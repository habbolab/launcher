//! Requests that need no login.
use std::{collections::HashMap, sync::LazyLock, time::Duration};

use reqwest::{Client, Method, Response};
use serde::{Deserialize, Serialize};

const MOST: usize = 8 * 1024 * 1024;
// A connection is not kept for the next request: the other side may have closed it by then.
static CLIENT: LazyLock<Client> = LazyLock::new(|| {
    let client = Client::builder().timeout(Duration::from_secs(20)).pool_max_idle_per_host(0);
    client.build().expect("there is TLS")
});

#[derive(Deserialize, Serialize)]
pub struct Request {
    pub address: String,
    #[serde(default = "get")]
    pub method: String,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    pub referrer: Option<String>,
    pub body: Option<String>,
}

#[derive(Deserialize, Serialize)]
pub struct Answer {
    pub status: u16,
    pub text: String,
}

fn get() -> String {
    "GET".into()
}

fn say(error: reqwest::Error) -> String {
    let what = if error.is_timeout() { "does not answer" } else { "can not be reached" };
    let host = error.url().and_then(|url| url.host_str()).unwrap_or("The website");
    format!("{host} {what}")
}

async fn read(mut response: Response) -> Result<Vec<u8>, String> {
    let mut data = Vec::new();
    while let Some(part) = response.chunk().await.map_err(say)? {
        if data.len() + part.len() > MOST {
            return Err("the answer is too big".into());
        }
        data.extend_from_slice(&part);
    }
    Ok(data)
}

pub async fn ask(request: Request) -> Result<Answer, String> {
    let method = Method::from_bytes(request.method.as_bytes()).map_err(|error| error.to_string())?;
    let mut asking = CLIENT.request(method, &request.address);
    for (name, value) in &request.headers {
        asking = asking.header(name, value);
    }
    if let Some(body) = request.body {
        asking = asking.body(body);
    }
    let response = asking.send().await.map_err(say)?;
    let status = response.status().as_u16();
    Ok(Answer { status, text: String::from_utf8_lossy(&read(response).await?).into_owned() })
}

pub async fn file(address: &str) -> Result<Vec<u8>, String> {
    let response = CLIENT.get(address).header("cache-control", "no-cache").send().await.map_err(say)?;
    if !response.status().is_success() {
        return Err(format!("{address}: HTTP {}", response.status().as_u16()));
    }
    read(response).await
}

/// Whether there is somebody at an address at all.
pub async fn reach(address: String) -> Result<(), String> {
    CLIENT.get(address).send().await.map(drop).map_err(say)
}
