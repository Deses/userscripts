// ==UserScript==
// @name         X.com link swapper
// @namespace    https://github.com/Deses/userscripts
// @version      2.1
// @description  Hijack share button to copy an embed link directly, strip params; add a media download button (via the FxTwitter API)
// @author       ReeceDonovan & Deses
// @match        https://twitter.com/*
// @match        https://mobile.twitter.com/*
// @match        https://tweetdeck.twitter.com/*
// @match        https://x.com/*
// @match        https://pro.x.com/*
// @icon         https://abs.twimg.com/favicons/twitter.2.ico
// @license      BSD-3-Clause
// @updateURL    https://raw.githubusercontent.com/Deses/userscripts/refs/heads/main/X.com%20link%20swapper.user.js
// @downloadURL  https://raw.githubusercontent.com/Deses/userscripts/refs/heads/main/X.com%20link%20swapper.user.js
// @grant        GM_xmlhttpRequest
// @grant        GM_download
// @connect      api.fxtwitter.com
// @connect      video.twimg.com
// @connect      pbs.twimg.com
// ==/UserScript==
(function () {
  "use strict";

  // -- Config ----------------------------------------------------------------

  const TARGET_DOMAIN = "fixvx.com"; // e.g. "fixupx.com", "fxtwitter.com", "fixvx.com", "vxtwitter.com"
  const LANGUAGE = "en";              // 2-letter code appended as /en, or "" to skip

  // -- Toast -----------------------------------------------------------------

  let toastEl = null;
  let toastTimer = null;

  function injectStyles() {
    const style = document.createElement("style");
    style.textContent = `
      #ls-toast {
        position: fixed;
        bottom: 28px;
        left: 50%;
        transform: translateX(-50%) translateY(12px);
        background: #1d9bf0;
        color: #fff;
        font-family: -apple-system, "Segoe UI", Roboto, sans-serif;
        font-size: 14px;
        font-weight: 500;
        line-height: 1;
        padding: 10px 16px;
        border-radius: 9999px;
        box-shadow: 0 4px 16px rgba(0,0,0,0.25);
        pointer-events: none;
        opacity: 0;
        transition: opacity 180ms ease, transform 180ms ease;
        z-index: 999999;
        white-space: nowrap;
      }
      #ls-toast.ls-visible {
        opacity: 1;
        transform: translateX(-50%) translateY(0);
      }
    `;
    document.head.appendChild(style);
  }

  function showToast(message, durationMs = 2200) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.id = "ls-toast";
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = message;
    toastEl.classList.remove("ls-visible");
    void toastEl.offsetWidth;
    toastEl.classList.add("ls-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("ls-visible"), durationMs);
  }

  // -- Helpers ---------------------------------------------------------------

  // X serves some accounts a build whose posts lack data-xp-post.
  function findPost(el) {
    return el.closest("article[data-xp-post]") || el.closest("article");
  }

  // The analytics link in the action bar and the wrapper's data-href always
  // belong to the post itself; plain /status/ links can also point at a quoted
  // post. Some builds have no analytics link.
  function getStatusPath(article) {
    const analyticsLink = article.querySelector('a[href*="/status/"][href$="/analytics"]');
    if (analyticsLink) {
      return analyticsLink.getAttribute("href");
    }
    const wrapper = article.closest('[data-href*="/status/"]');
    if (wrapper) {
      return wrapper.getAttribute("data-href");
    }
    const statusLink = article.querySelector('a[href*="/status/"]');
    return statusLink ? statusLink.getAttribute("href") : null;
  }

  function buildEmbedUrl(href) {
    let path;
    try {
      path = new URL(href, "https://x.com").pathname;
    } catch {
      path = href.split("?")[0].split("#")[0];
    }
    // Truncate anything after /status/<id> (/quotes, /retweets, /likes, etc.)
    const match = path.match(/^(\/[^/]+\/status\/\d+)/);
    path = match ? match[1] : path;
    const lang = LANGUAGE ? `/${LANGUAGE}` : "";
    return `https://${TARGET_DOMAIN}${path}${lang}`;
  }

  function copyAndToast(url) {
    navigator.clipboard
      .writeText(url)
      .then(() => showToast(`🔗 Copied as ${TARGET_DOMAIN}`))
      .catch((err) => {
        console.error("[LinkSwapper] Clipboard write failed:", err);
        showToast("⚠️ Copy failed");
      });
  }

  // -- Share button interception ---------------------------------------------
  // Capture phase, so we run before X's own listeners. X's menu opens on
  // pointerdown, so those are swallowed too; the copy itself happens on click.

  function getShareTarget(event) {
    const btn = event.target.closest('button[data-engagement-action="share"]');
    const article = btn && findPost(btn);
    return article ? getStatusPath(article) : null;
  }

  for (const type of ["pointerdown", "mousedown"]) {
    document.addEventListener(
      type,
      (event) => {
        if (getShareTarget(event)) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
      true
    );
  }

  document.addEventListener(
    "click",
    (event) => {
      const statusPath = getShareTarget(event);
      if (!statusPath) return;

      event.preventDefault();
      event.stopPropagation();

      copyAndToast(buildEmbedUrl(statusPath));
    },
    true // capture phase
  );

  // -- Download button (FxTwitter API, any tweet with media) -----------------
  // Filled "download" icon (single path, matches X's own icon style), inlined
  // so nothing is hotlinked.
  const DOWNLOAD_ICON_PATH =
    '<path d="M12 15.5a1 1 0 0 1-.71-.29l-4-4a1 1 0 1 1 1.42-1.42L11 12.09V4a1 1 0 1 1 2 0v8.09' +
    'l2.29-2.3a1 1 0 1 1 1.42 1.42l-4 4a1 1 0 0 1-.71.29zM5 18a1 1 0 0 0 0 2h14a1 1 0 1 0 0-2z"/>';

  function getStatusId(article) {
    const statusPath = getStatusPath(article);
    const match = statusPath && statusPath.match(/\/status\/(\d+)/);
    return match ? match[1] : null;
  }

  function hasMedia(article) {
    return !!article.querySelector('video, img[src*="pbs.twimg.com/media/"]');
  }

  // Goes through GM_xmlhttpRequest because X's CSP blocks page-level fetches
  // to other origins.
  function fetchTweet(tweetId) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: "GET",
        url: `https://api.fxtwitter.com/status/${tweetId}`,
        responseType: "json",
        onload: (res) => {
          const tweet = res.response?.tweet;
          if ((res.status === 200) && tweet) {
            resolve(tweet);
          } else {
            reject(new Error(`FxTwitter API returned ${res.status}`));
          }
        },
        onerror: () => reject(new Error("FxTwitter API request failed")),
      });
    });
  }

  // The media shown under a tweet can belong to the quoted tweet instead.
  // For videos, FxTwitter's `url` is already the highest-bitrate mp4.
  function collectMediaUrls(tweet) {
    const media = tweet.media?.all?.length ? tweet.media.all : (tweet.quote?.media?.all || []);
    return media.map((item) => {
      const isBarePhoto = (item.type === "photo") && !item.url.includes("?");
      return isBarePhoto ? `${item.url}?name=orig` : item.url;
    });
  }

  function fileNameFor(tweet, url, index, total) {
    const ext = new URL(url).pathname.split(".").pop();
    const suffix = (total > 1) ? `_${index + 1}` : "";
    return `${tweet.author.screen_name}_${tweet.id}${suffix}.${ext}`;
  }

  function saveFile(url, name) {
    return new Promise((resolve, reject) => {
      GM_download({ url, name, onload: resolve, onerror: reject, ontimeout: reject });
    });
  }

  async function downloadTweetMedia(tweetId) {
    showToast("⬇️ Fetching media...");
    try {
      const tweet = await fetchTweet(tweetId);
      const urls = collectMediaUrls(tweet);
      if (!urls.length) {
        showToast("⚠️ No media found");
        return;
      }
      await Promise.all(urls.map((url, i) => saveFile(url, fileNameFor(tweet, url, i, urls.length))));
      showToast(`⬇️ Downloaded ${urls.length} file${(urls.length > 1) ? "s" : ""}`);
    } catch (err) {
      console.error("[LinkSwapper] Download failed:", err);
      showToast("⚠️ Download failed");
    }
  }

  // X's buttons are plain Tailwind classes, so a clone of the bookmark keeps
  // its hover pill and colours without any extra CSS.
  function makeDownloadButton(article, bookmarkEl) {
    const wrapperClone = bookmarkEl.cloneNode(true);
    wrapperClone.setAttribute("data-engagement-action", "download");
    wrapperClone.removeAttribute("data-ls-download");
    const btn = wrapperClone.querySelector("button") || wrapperClone;
    btn.removeAttribute("id");
    btn.removeAttribute("aria-pressed");
    btn.removeAttribute("data-base-ui-tooltip-trigger");
    btn.setAttribute("aria-label", "Download media");
    btn.title = "Download media";

    // On a single-post page the bookmark count sits next to the icon; drop it
    // so it does not show up as a fake "download count".
    const svg = wrapperClone.querySelector("svg");
    for (const sibling of [...svg.parentElement.children]) {
      if (sibling !== svg) {
        sibling.remove();
      }
    }
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.innerHTML = DOWNLOAD_ICON_PATH;

    btn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();

      const statusId = getStatusId(article);
      if (!statusId) {
        showToast("⚠️ Could not resolve tweet id");
        return;
      }
      downloadTweetMedia(statusId);
    });
    return wrapperClone;
  }

  function insertDownloadButtons(root = document) {
    const bookmarks = root.querySelectorAll('[data-engagement-action="bookmark"]:not([data-ls-download])');
    bookmarks.forEach((bookmarkEl) => {
      const article = findPost(bookmarkEl);
      // No article yet, or no media (yet): leave unmarked so a later mutation
      // pass (e.g. media finishing its lazy load) can pick it back up.
      if (!article || !hasMedia(article)) return;

      bookmarkEl.setAttribute("data-ls-download", "1");
      bookmarkEl.insertAdjacentElement("afterend", makeDownloadButton(article, bookmarkEl));
    });
  }

  function observeForDownloadButtons() {
    insertDownloadButtons();
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.addedNodes.length) {
          insertDownloadButtons(document);
          break;
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  // -- Fallback: manual copy of a twitter/x URL (v1.1 behaviour) -------------

  document.addEventListener("copy", (event) => {
    const text = (
      event.clipboardData?.getData("text") ||
      event.target?.innerText ||
      ""
    ).trim();
    if (!text || !/^https:\/\/(www\.)?(twitter|x)\.com\/.+\/status\/\d+/.test(text)) return;

    event.preventDefault();
    try {
      const parsed = new URL(text);
      parsed.search = "";
      parsed.hash = "";
      copyAndToast(buildEmbedUrl(parsed.pathname));
    } catch {
      copyAndToast(buildEmbedUrl(text));
    }
  });

  // -- Init ------------------------------------------------------------------

  if (document.head) injectStyles();
  else document.addEventListener("DOMContentLoaded", injectStyles);

  if (document.body) observeForDownloadButtons();
  else document.addEventListener("DOMContentLoaded", observeForDownloadButtons);
})();
