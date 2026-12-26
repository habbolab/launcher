//! What each system does in its own way.
use tauri::{webview::PlatformWebview, Runtime, Webview};

#[cfg(target_os = "macos")]
const SAFARI: &str = "/Applications/Safari.app/Contents/Info";

/// Websites judge a browser by its name, and on a Mac a window like this one leaves out which Safari it is.
#[cfg(target_os = "macos")]
pub fn agent() -> Option<String> {
    let asked = std::process::Command::new("/usr/bin/defaults")
        .args(["read", SAFARI, "CFBundleShortVersionString"])
        .output()
        .ok()?;
    let version = String::from_utf8(asked.stdout).ok()?;
    let version = version.trim();
    (!version.is_empty()).then(|| {
        format!(
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) \
             Version/{version} Safari/605.1.15"
        )
    })
}

#[cfg(not(target_os = "macos"))]
pub fn agent() -> Option<String> {
    None
}

/// A hidden page keeps its pace: a client in the background is still in the hotel.
pub fn stay_awake<R: Runtime>(view: &Webview<R>) {
    #[cfg(target_os = "macos")]
    let _ = view.with_webview(|view| {
        use objc2::{msg_send, runtime::AnyObject, sel};
        let view = view.inner() as *mut AnyObject;
        unsafe {
            let configuration: *mut AnyObject = msg_send![view, configuration];
            let preferences: *mut AnyObject = msg_send![configuration, preferences];
            let can: bool = msg_send![preferences, respondsToSelector: sel!(_setHiddenPageDOMTimerThrottlingEnabled:)];
            if can {
                let _: () = msg_send![preferences, _setHiddenPageDOMTimerThrottlingEnabled: false];
            }
        }
    });
    #[cfg(not(target_os = "macos"))]
    let _ = view;
}

pub fn mute<R: Runtime>(view: &Webview<R>, muted: bool) -> tauri::Result<()> {
    view.with_webview(move |view| set_muted(view, muted))
}

#[cfg(target_os = "macos")]
fn set_muted(view: PlatformWebview, muted: bool) {
    use objc2::{msg_send, runtime::AnyObject, sel};
    let view = view.inner() as *mut AnyObject;
    unsafe {
        let can: bool = msg_send![view, respondsToSelector: sel!(_setPageMuted:)];
        if can {
            let _: () = msg_send![view, _setPageMuted: usize::from(muted)];
        }
    }
}

#[cfg(windows)]
fn set_muted(view: PlatformWebview, muted: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_8;
    use windows_core::Interface;
    unsafe {
        let page = view.controller().CoreWebView2().and_then(|page| page.cast::<ICoreWebView2_8>());
        if let Ok(page) = page {
            let _ = page.SetIsMuted(muted);
        }
    }
}

#[cfg(target_os = "linux")]
fn set_muted(view: PlatformWebview, muted: bool) {
    use webkit2gtk::WebViewExt;
    view.inner().set_is_muted(muted);
}

/// Closes the window in front when it is not ours, as one a website opened to log in.
#[cfg(target_os = "macos")]
pub fn close_popup(window: *mut std::ffi::c_void) -> bool {
    use objc2::{class, msg_send, runtime::AnyObject};
    unsafe {
        let app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
        let front: *mut AnyObject = msg_send![app, keyWindow];
        if front.is_null() || std::ptr::eq(front.cast(), window) {
            return false;
        }
        let _: () = msg_send![front, performClose: std::ptr::null_mut::<AnyObject>()];
        true
    }
}
