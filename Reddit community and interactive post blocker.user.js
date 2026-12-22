// ==UserScript==
// @name         Reddit community and interactive post blocker
// @namespace    https://github.com/Deses/userscripts
// @version      1.1
// @description  Adds a "Block community" button next to "Join" on recommended posts and hides blocked communities and interactive posts from your feeds
// @author       Deses
// @match        https://www.reddit.com/*
// @icon         https://www.redditstatic.com/shreddit/assets/favicon/192x192.png
// @license      BSD-3-Clause
// @run-at       document-start
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_registerMenuCommand
// @updateURL    https://raw.githubusercontent.com/Deses/userscripts/refs/heads/main/Reddit%20community%20and%20interactive%20post%20blocker.user.js
// @downloadURL  https://raw.githubusercontent.com/Deses/userscripts/refs/heads/main/Reddit%20community%20and%20interactive%20post%20blocker.user.js
// ==/UserScript==

(function () {
    "use strict";

    // -- Config --------------------------------------------------------------

    const STORAGE_KEY = "blockedCommunities";
    const HIDE_INTERACTIVE_KEY = "hideInteractivePosts";
    const INTERACTIVE_MENU_ID = "rcb-toggle-interactive";
    const TOAST_DURATION_MS = 6000;
    // Posts on a community's own page use "SubredditFeed", so they stay visible.
    const FEED_POST = 'shreddit-post[view-context="AggregateFeed"]';

    // -- Block list ----------------------------------------------------------

    function normalizeName(name) {
        return name.trim().replace(/^\/?r\//i, "").toLowerCase();
    }

    function getBlocked() {
        return GM_getValue(STORAGE_KEY, []);
    }

    function saveBlocked(names) {
        const validNames = names.map(normalizeName).filter((name) => /^[\w-]+$/.test(name));
        GM_setValue(STORAGE_KEY, [...new Set(validNames)].sort());
        renderHideRules();
    }

    function blockCommunity(name) {
        saveBlocked([...getBlocked(), name]);
        showToast(`Blocked r/${name}`, () => unblockCommunity(name));
    }

    function unblockCommunity(name) {
        const target = normalizeName(name);
        saveBlocked(getBlocked().filter((blocked) => blocked !== target));
    }

    function editBlocked() {
        const answer = window.prompt("Blocked communities, separated by commas:", getBlocked().join(", "));
        if (answer !== null) {
            saveBlocked(answer.split(","));
        }
    }

    // -- Interactive posts ---------------------------------------------------

    function isHidingInteractive() {
        return GM_getValue(HIDE_INTERACTIVE_KEY, true);
    }

    function toggleInteractive() {
        GM_setValue(HIDE_INTERACTIVE_KEY, !isHidingInteractive());
        applyInteractiveSetting();
    }

    function applyInteractiveSetting() {
        renderHideRules();
        const status = isHidingInteractive() ? "ON" : "OFF";
        GM_registerMenuCommand(`Hide interactive posts: ${status}`, toggleInteractive, { id: INTERACTIVE_MENU_ID });
    }

    // -- Styles --------------------------------------------------------------

    const hideStyle = document.createElement("style");
    const uiStyle = document.createElement("style");
    uiStyle.textContent = `
      .rcb-block-btn {
        position: relative;
        height: 24px;
        padding: 0 11px;
        border: none;
        border-radius: 999px;
        background: var(--color-secondary-background);
        color: var(--color-secondary-plain);
        font: 700 12px/12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        white-space: nowrap;
        cursor: pointer;
      }
      .rcb-block-btn:hover {
        background: var(--color-secondary-background-hover);
      }
      #rcb-toast {
        position: fixed;
        bottom: 28px;
        left: 50%;
        transform: translateX(-50%);
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 10px 16px;
        border-radius: 999px;
        background: #ff4500;
        color: #fff;
        font: 500 14px/1 -apple-system, "Segoe UI", Roboto, sans-serif;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
        z-index: 999999;
      }
      #rcb-toast button {
        padding: 0;
        border: none;
        background: none;
        color: inherit;
        font: inherit;
        font-weight: 700;
        text-decoration: underline;
        cursor: pointer;
      }
    `;

    function renderHideRules() {
        const articles = getBlocked().map((name) => `article:has(> ${FEED_POST}[subreddit-name="${name}" i])`);
        if (isHidingInteractive()) {
            // Reddit only renders the join button for communities you have not joined.
            articles.push(`article:has(> ${FEED_POST}[post-type="customPost"]):has(shreddit-join-button)`);
        }
        hideStyle.textContent = articles
            .map((article) => `${article}, ${article} + hr { display: none !important; }`)
            .join("\n");
    }

    // -- Toast ---------------------------------------------------------------

    let toastTimer = null;

    function removeToast() {
        clearTimeout(toastTimer);
        document.getElementById("rcb-toast")?.remove();
    }

    function showToast(message, onUndo) {
        removeToast();
        const toast = document.createElement("div");
        toast.id = "rcb-toast";
        const undoButton = document.createElement("button");
        undoButton.type = "button";
        undoButton.textContent = "Undo";
        undoButton.addEventListener("click", () => {
            onUndo();
            removeToast();
        });
        toast.append(message, undoButton);
        document.body.appendChild(toast);
        toastTimer = setTimeout(removeToast, TOAST_DURATION_MS);
    }

    // -- Block buttons -------------------------------------------------------

    function makeBlockButton(name) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "rcb-block-btn";
        button.textContent = "Block community";
        button.title = `Hide r/${name} from your feeds`;
        button.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            blockCommunity(name);
        });
        return button;
    }

    function insertBlockButtons() {
        const joinButtons = document.querySelectorAll(`${FEED_POST} shreddit-join-button:not([data-rcb])`);
        joinButtons.forEach((joinButton) => {
            joinButton.setAttribute("data-rcb", "");
            const name = joinButton.closest("shreddit-post").getAttribute("subreddit-name");
            joinButton.before(makeBlockButton(name));
        });
    }

    // -- Init ----------------------------------------------------------------

    function observeFeed() {
        insertBlockButtons();
        const observer = new MutationObserver(insertBlockButtons);
        observer.observe(document.body, { childList: true, subtree: true });
    }

    document.documentElement.append(hideStyle, uiStyle);
    applyInteractiveSetting();
    GM_addValueChangeListener(STORAGE_KEY, renderHideRules);
    GM_addValueChangeListener(HIDE_INTERACTIVE_KEY, applyInteractiveSetting);
    GM_registerMenuCommand("Edit blocked communities", editBlocked);

    if (document.body) {
        observeFeed();
    } else {
        document.addEventListener("DOMContentLoaded", observeFeed);
    }
})();
