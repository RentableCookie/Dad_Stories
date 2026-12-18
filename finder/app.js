/* Story Finder — offline story picker for Dad's Yoto recordings.
   Plain JavaScript, no frameworks, no network calls. All data lives in this
   phone's localStorage under keys starting with "finder:". */
(function () {
  "use strict";

  var APP_VERSION = "1.0.0";
  var WPM = 130;
  // The girls' names are typed once on the phone and kept there, so they never
  // appear in the app's published code.
  var NKEY = "finder:names:v1";
  var KIDS = (function () {
    try { var n = JSON.parse(localStorage.getItem(NKEY)); if (n && n.older && n.younger) return n; } catch (e) {}
    return null;
  })();
  function kid(k) { return KIDS ? KIDS[k] : (k === "older" ? "Older girl" : "Younger girl"); }
  var THEMES = [
    ["animals", "Animals"], ["machines", "Trucks & machines"], ["winter", "Winter & snow"],
    ["bedtime", "Bedtime & calm"], ["funny", "Funny"], ["family", "Family"],
    ["adventure", "Gentle adventure"], ["other", "Other"]
  ];
  var THEME_LABEL = {}; THEMES.forEach(function (t) { THEME_LABEL[t[0]] = t[1]; });
  var SCARY_LABEL = { none: "Nothing scary", mild: "Mild peril", "skip-bedtime": "Read it first: skip for bedtime" };
  var SCARY_SHORT = { none: "Nothing scary", mild: "Mild peril", "skip-bedtime": "Skip for bedtime" };
  var SCARY_RANK = { none: 0, mild: 1, "skip-bedtime": 2 };
  var LANG_LABEL = { en: "English", fr: "French", "en+fr": "English + French" };

  // ---------- Storage ----------
  var KEY = "finder:data:v1";
  var FKEY = "finder:filters:v1";
  function blankData() {
    return { favourites: {}, recorded: {}, hits: {}, queue: [], requests: [], custom: [], pastedText: {} };
  }
  function loadData() {
    try {
      var d = JSON.parse(localStorage.getItem(KEY));
      if (!d || typeof d !== "object") return blankData();
      var b = blankData();
      Object.keys(b).forEach(function (k) { if (d[k] === undefined) d[k] = b[k]; });
      return d;
    } catch (e) { return blankData(); }
  }
  var data = loadData();
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); }
    catch (e) { toast("Couldn't save. Phone storage may be full."); }
  }
  var defaultFilters = { who: "any", maxMin: 0, scary: "mild", themes: [], lang: "any" };
  var filters = (function () {
    try { var f = JSON.parse(localStorage.getItem(FKEY)); return f ? Object.assign({}, defaultFilters, f) : Object.assign({}, defaultFilters); }
    catch (e) { return Object.assign({}, defaultFilters); }
  })();
  function saveFilters() { localStorage.setItem(FKEY, JSON.stringify(filters)); }

  // Ask Android to keep our storage even when space is low.
  if (navigator.storage && navigator.storage.persist) { navigator.storage.persist().catch(function () {}); }

  // ---------- Text analysis (used for every story, and for "Add your own") ----------
  function words(t) { return (t || "").match(/[\p{L}\p{N}'’-]+/gu) || []; }
  function analyse(text) {
    var w = words(text);
    var n = w.length;
    var sentences = (text || "").split(/[.!?…]+["»”’]?\s+|\n\s*\n/).filter(function (s) { return /\p{L}/u.test(s); }).length || 1;
    var longW = w.filter(function (x) { return x.replace(/['’-]/g, "").length >= 7; }).length;
    var avgLen = n / sentences;
    var longPct = n ? (longW / n) * 100 : 0;
    // Simple: short sentences and mostly short, everyday words.
    var level = (avgLen + longPct * 0.5) >= 13.5 ? "medium" : "simple";
    return { wordCount: n, minutes: n ? Math.max(1, Math.ceil(n / WPM)) : 0, readingLevel: level };
  }
  function detectLanguage(text) {
    var w = words((text || "").toLowerCase());
    var fr = { le: 1, la: 1, les: 1, et: 1, est: 1, une: 1, des: 1, dans: 1, il: 1, elle: 1, pas: 1, que: 1, qui: 1, avec: 1, pour: 1, sur: 1, mais: 1, du: 1, au: 1, je: 1, tu: 1, nous: 1, petit: 1, petite: 1 };
    var en = { the: 1, and: 1, is: 1, was: 1, he: 1, she: 1, it: 1, to: 1, in: 1, with: 1, said: 1, of: 1, they: 1, you: 1, on: 1, but: 1, little: 1 };
    var f = 0, e = 0;
    w.forEach(function (x) { if (fr[x]) f++; if (en[x]) e++; });
    if (f > 3 && e > 3 && Math.min(f, e) / Math.max(f, e) > 0.35) return "en+fr";
    return f > e ? "fr" : "en";
  }

  // ---------- Stories ----------
  function prep(s, isCustom) {
    var st = Object.assign({}, s);
    var pasted = data.pastedText[st.id];
    if (!st.text && pasted) st.text = pasted;
    st.hasText = !!(st.text && st.text.trim());
    if (st.hasText) {
      var a = analyse(st.text);
      st.wordCount = a.wordCount;
      st.minutes = a.minutes;
      if (!st.readingLevel) st.readingLevel = a.readingLevel;
    }
    st.theme = st.theme || [];
    st.custom = !!isCustom;
    if (isCustom && !st.rights) st.rights = "own";
    return st;
  }
  function allStories() {
    return (window.LIBRARY || []).map(function (s) { return prep(s, false); })
      .concat(data.custom.map(function (s) { return prep(s, true); }));
  }
  function byId(id) {
    var list = allStories();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  // ---------- Filtering & sorting ----------
  function matches(s, f) {
    if (f.who === "older" && !(s.ageFit === "older" || s.ageFit === "both")) return false;
    if (f.who === "younger" && !(s.ageFit === "younger" || s.ageFit === "both")) return false;
    if (f.who === "both" && s.ageFit !== "both") return false;
    if (f.maxMin && s.minutes && s.minutes > f.maxMin) return false;
    if (f.scary === "none" && s.scary !== "none") return false;
    if (f.scary === "mild" && s.scary === "skip-bedtime") return false;
    if (f.themes.length && !f.themes.some(function (t) { return s.theme.indexOf(t) >= 0; })) return false;
    if (f.lang === "en" && s.language === "fr") return false;
    if (f.lang === "fr" && s.language === "en") return false;
    return true;
  }
  function sortScore(s) {
    // Hits first, then stories not yet recorded, then recorded ones.
    if (data.hits[s.id]) return 0;
    if (!data.recorded[s.id]) return 1;
    return 2;
  }
  function sorted(list) {
    return list.map(function (s, i) { return [s, i]; })
      .sort(function (a, b) { return (sortScore(a[0]) - sortScore(b[0])) || (a[1] - b[1]); })
      .map(function (x) { return x[0]; });
  }
  function moreLikeThis(s) {
    return allStories().filter(function (o) { return o.id !== s.id; }).map(function (o) {
      var score = 0;
      o.theme.forEach(function (t) { if (s.theme.indexOf(t) >= 0) score += 3; });
      if (o.ageFit === s.ageFit || o.ageFit === "both") score += 2;
      if (SCARY_RANK[o.scary] <= SCARY_RANK[s.scary]) score += 1; else score -= 3;
      if (s.series && o.series === s.series) score += 4;
      if (data.hits[o.id]) score += 1;
      return [o, score];
    }).filter(function (x) { return x[1] >= 4; })
      .sort(function (a, b) { return b[1] - a[1]; }).slice(0, 4).map(function (x) { return x[0]; });
  }

  // ---------- Helpers ----------
  function esc(t) {
    return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function today() { var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function niceDate(iso) {
    if (!iso) return "";
    var d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso);
    return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
  }
  function whoText(a) {
    if (a === "both") return "Both girls";
    if (a === "older") return kid("older");
    if (a === "younger") return kid("younger");
    return "Not set";
  }
  function paragraphs(t) {
    return (t || "").split(/\n\s*\n/).map(function (p) { return p.trim(); }).filter(Boolean)
      .map(function (p) { return "<p>" + esc(p).replace(/\n/g, "<br>") + "</p>"; }).join("");
  }
  function slug(t) {
    return (t || "story").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "story";
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  var toastTimer;
  function toast(msg) {
    var el = document.getElementById("toast");
    el.textContent = msg; el.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2600);
  }
  function minutesText(s) {
    if (!s.minutes) return "";
    return s.minutes + " min";
  }

  // ---------- Card ----------
  function card(s) {
    var flags = [];
    if (data.hits[s.id]) flags.push('<span class="flag">♥ Hit</span>');
    if (data.favourites[s.id]) flags.push('<span class="flag">★ Saved</span>');
    if (data.recorded[s.id]) flags.push('<span class="flag">✓ Recorded ' + esc(niceDate(data.recorded[s.id])) + "</span>");
    if (data.queue.indexOf(s.id) >= 0) flags.push('<span class="flag">● To record</span>');
    var tags = ['<span class="tag">' + esc(whoText(s.ageFit)) + "</span>"];
    if (s.minutes) tags.push('<span class="tag">' + esc(minutesText(s)) + "</span>");
    tags.push('<span class="tag">' + esc(LANG_LABEL[s.language] || "English") + "</span>");
    tags.push('<span class="tag scary-' + esc(s.scary) + '">' + esc(SCARY_SHORT[s.scary] || "Scary: not set") + "</span>");
    if (s.rights === "link" && !s.hasText) tags.push('<span class="tag">Link only</span>');
    if (s.custom) tags.push('<span class="tag">Your story</span>');
    return '<a class="card" href="#/story/' + encodeURIComponent(s.id) + '">' +
      '<div class="t">' + esc(s.title) + "</div>" +
      (s.summary ? '<div class="s">' + esc(s.summary) + "</div>" : "") +
      '<div class="meta">' + tags.join("") + "</div>" +
      (flags.length ? '<div class="meta" style="margin-top:6px">' + flags.join(" ") + "</div>" : "") +
      "</a>";
  }

  // ---------- Screens ----------
  function chip(group, value, label, on) {
    return '<button class="chip' + (on ? " on" : "") + '" data-act="filter" data-group="' + group + '" data-value="' + esc(value) + '" aria-pressed="' + on + '">' + esc(label) + "</button>";
  }
  function openRequests() { return data.requests.filter(function (r) { return !r.done; }); }
  function requestBlock(r, compact) {
    return '<div class="req"><div class="topic">“' + esc(r.topic) + '”</div>' +
      '<div class="muted small">' + (r.who ? "Asked by " + esc(r.who) + " · " : "") + esc(niceDate(r.date)) + "</div>" +
      '<div class="row"><button class="btn sm" data-act="req-done" data-id="' + esc(r.id) + '">✓ Done</button>' +
      (compact ? "" : '<button class="btn sm danger" data-act="req-del" data-id="' + esc(r.id) + '">Delete</button>') +
      "</div></div>";
  }

  function renderFind() {
    var all = allStories();
    var res = sorted(all.filter(function (s) { return matches(s, filters); }));
    var hiddenScary = 0;
    if (filters.scary !== "all") {
      var loose = Object.assign({}, filters, { scary: "all" });
      hiddenScary = all.filter(function (s) { return matches(s, loose); }).length - res.length;
    }
    var reqs = openRequests();
    var h = "";
    if (!KIDS) h += namesForm(true);
    if (reqs.length) {
      h += "<h2 style='margin-top:4px'>Requests (" + reqs.length + ")</h2>";
      h += reqs.slice(0, 3).map(function (r) { return requestBlock(r, true); }).join("");
      if (reqs.length > 3) h += '<p><a href="#/lists/requests">See all ' + reqs.length + " requests</a></p>";
    }
    h += "<h1>Find a story</h1>";
    h += '<div class="filters">';
    h += '<div class="frow"><div class="lbl">WHO IS IT FOR?</div><div class="chips">' +
      chip("who", "older", kid("older"), filters.who === "older") +
      chip("who", "younger", kid("younger"), filters.who === "younger") +
      chip("who", "both", "Both", filters.who === "both") +
      chip("who", "any", "Any", filters.who === "any") + "</div></div>";
    h += '<div class="frow"><div class="lbl">HOW LONG? (AT MOST)</div><div class="chips">' +
      [[3, "3 min"], [5, "5 min"], [8, "8 min"], [0, "Any"]].map(function (m) {
        return chip("maxMin", m[0], m[1], filters.maxMin === m[0]);
      }).join("") + "</div></div>";
    h += '<div class="frow"><div class="lbl">SCARY CHECK</div><div class="chips">' +
      chip("scary", "none", "Nothing scary", filters.scary === "none") +
      chip("scary", "mild", "Mild OK", filters.scary === "mild") +
      chip("scary", "all", "Show all", filters.scary === "all") + "</div></div>";
    h += '<div class="frow"><div class="lbl">THEME</div><div class="chips">' +
      THEMES.map(function (t) { return chip("theme", t[0], t[1], filters.themes.indexOf(t[0]) >= 0); }).join("") + "</div></div>";
    h += '<div class="frow"><div class="lbl">LANGUAGE</div><div class="chips">' +
      chip("lang", "any", "Any", filters.lang === "any") +
      chip("lang", "en", "English", filters.lang === "en") +
      chip("lang", "fr", "Français", filters.lang === "fr") + "</div></div>";
    h += "</div>";
    h += '<div class="resultbar"><strong>' + res.length + (res.length === 1 ? " story" : " stories") + "</strong>" +
      '<button class="linkbtn" data-act="reset-filters">Clear filters</button></div>';
    if (hiddenScary > 0) {
      h += '<p class="muted small">' + hiddenScary + " more hidden by the scary check. " +
        '<button class="linkbtn" data-act="filter" data-group="scary" data-value="all">Show them</button></p>';
    }
    if (!res.length) h += '<div class="empty">No stories match all of these. Try a longer time or fewer themes.</div>';
    h += res.map(card).join("");
    return h;
  }

  function namesForm(first) {
    return '<div class="card form">' + (first ? "<h2>Who are the stories for?</h2><p class='muted small'>Type the girls' names once. They stay on this phone.</p>" : "") +
      '<label class="f" for="nm-older">Older girl</label><input type="text" id="nm-older" value="' + esc(KIDS ? KIDS.older : "") + '" autocomplete="off">' +
      '<label class="f" for="nm-younger">Younger girl</label><input type="text" id="nm-younger" value="' + esc(KIDS ? KIDS.younger : "") + '" autocomplete="off">' +
      '<div class="actions"><button class="btn primary wide" data-act="names-save">Save names</button></div></div>';
  }
  function fact(k, v, note) {
    return '<div class="fact"><div class="k">' + esc(k) + '</div><div class="v">' + v + (note ? '<span class="note">' + esc(note) + "</span>" : "") + "</div></div>";
  }
  var storyLang = {};
  function renderStory(id) {
    var s = byId(id);
    if (!s) return '<a class="back" href="#/">‹ Back</a><div class="empty">That story isn\'t here any more.</div>';
    var fav = !!data.favourites[s.id], rec = data.recorded[s.id], hit = !!data.hits[s.id], q = data.queue.indexOf(s.id) >= 0;
    var h = '<a class="back" href="javascript:history.back()">‹ Back</a>';
    h += "<h1>" + esc(s.title) + "</h1>";
    if (s.series) h += '<p class="muted">' + esc(s.series) + (s.order ? ", story " + s.order : "") + "</p>";
    if (s.summary) h += "<p>" + esc(s.summary) + "</p>";
    h += '<div class="facts">';
    h += fact("For", esc(s.ageFit === "both" ? "Good for both girls" : "Best for " + whoText(s.ageFit)));
    h += fact("Length", s.minutes ? "About " + s.minutes + " minute" + (s.minutes === 1 ? "" : "s") + " to read aloud" + (s.wordCount ? " (" + s.wordCount + " words)" : "") : "Not known yet",
      s.rights === "link" && !s.hasText ? "From the publisher's audio length." : "");
    h += fact("Language", esc(LANG_LABEL[s.language] || "English"));
    h += fact("Themes", esc(s.theme.map(function (t) { return THEME_LABEL[t] || t; }).join(", ") || "None set"));
    h += fact("Scary check", '<span class="tag scary-' + esc(s.scary) + '">' + esc(SCARY_LABEL[s.scary] || "Not set") + "</span>", s.scaryNote);
    h += fact("Reading level", s.readingLevel === "medium" ? "Medium: longer sentences, some new words" : s.readingLevel === "simple" ? "Simple: short sentences, everyday words" : "Not known yet");
    if (s.source || s.author) h += fact("Source", esc([s.author, s.source].filter(Boolean).join(" · ")));
    if (rec) h += fact("Recorded", "✓ " + esc(niceDate(rec)));
    h += "</div>";

    h += '<div class="actions">';
    h += '<button class="btn' + (fav ? " on" : "") + '" data-act="fav" data-id="' + esc(s.id) + '" aria-pressed="' + fav + '">' + (fav ? "★ Saved" : "☆ Favourite") + "</button>";
    h += '<button class="btn' + (rec ? " on" : "") + '" data-act="rec" data-id="' + esc(s.id) + '" aria-pressed="' + !!rec + '">' + (rec ? "✓ Recorded" : "Mark recorded") + "</button>";
    h += '<button class="btn' + (q ? " on" : "") + '" data-act="queue" data-id="' + esc(s.id) + '" aria-pressed="' + q + '">' + (q ? "● In To record" : "+ To record") + "</button>";
    h += '<button class="btn' + (hit ? " on" : "") + '" data-act="hit" data-id="' + esc(s.id) + '" aria-pressed="' + hit + '">' + (hit ? "♥ A hit!" : "♡ They asked again") + "</button>";
    if (s.hasText) {
      h += '<button class="btn primary wide" data-act="send" data-id="' + esc(s.id) + '">Send to recorder</button>';
      h += '<button class="btn" data-act="download" data-id="' + esc(s.id) + '">Save as file</button>';
      h += '<button class="btn" data-act="copy" data-id="' + esc(s.id) + '">Copy text</button>';
    }
    if (s.custom) {
      h += '<a class="btn" href="#/edit/' + encodeURIComponent(s.id) + '">Edit</a>';
      h += '<button class="btn danger" data-act="del-custom" data-id="' + esc(s.id) + '">Delete</button>';
    }
    h += "</div>";

    if (s.rights === "link") {
      var have = !!data.pastedText[s.id];
      h += '<h2>The story text</h2>';
      h += '<p class="muted small">' + (have
        ? "The full text is saved on this phone, so it works offline and can go to the recorder."
        : "This story isn't public domain, so its text can't be built into the app. Tap <strong>Get the text</strong> (needs internet, once) and the app downloads it from Storyberries onto this phone only.") + "</p>";
      if (s.link) {
        h += '<div class="actions">';
        if (!have) h += '<button class="btn primary wide" data-act="fetch-text" data-id="' + esc(s.id) + '">⤓ Get the text</button>';
        h += '<a class="btn" href="' + esc(s.link) + '" target="_blank" rel="noopener">Open website ↗</a>';
        h += '<button class="btn" data-act="clip-paste" data-id="' + esc(s.id) + '">Paste copied text</button></div>';
      }
      h += '<details' + (have ? "" : " open") + '><summary class="muted small" style="min-height:44px;display:flex;align-items:center">Check or edit the saved text</summary>';
      h += '<textarea id="paste-text" placeholder="The story text appears here. Check it, then tap Save text.">' + esc(data.pastedText[s.id] || "") + "</textarea>";
      h += '<div class="actions"><button class="btn wide" data-act="save-paste" data-id="' + esc(s.id) + '">Save text</button></div></details>';
    }

    if (s.hasText) {
      var lang = storyLang[s.id] || "en";
      if (s.textFr) {
        h += '<div class="langswitch">' +
          '<button class="chip big' + (lang === "en" ? " on" : "") + '" data-act="lang" data-id="' + esc(s.id) + '" data-value="en">English</button>' +
          '<button class="chip big' + (lang === "fr" ? " on" : "") + '" data-act="lang" data-id="' + esc(s.id) + '" data-value="fr">Français</button></div>';
      }
      h += '<div class="storytext" lang="' + (lang === "fr" || s.language === "fr" ? "fr" : "en") + '">' + paragraphs(lang === "fr" && s.textFr ? s.textFr : s.text) + "</div>";
    }

    var more = moreLikeThis(s);
    if (more.length) h += "<h2>More like this one</h2>" + more.map(card).join("");
    return h;
  }

  var listTab = "queue";
  function renderLists(tab) {
    if (tab) listTab = tab;
    var h = "<h1>My lists</h1>";
    var tabs = [["queue", "To record", data.queue.length], ["saved", "Saved", Object.keys(data.favourites).length],
      ["recorded", "Recorded", Object.keys(data.recorded).length], ["requests", "Requests", openRequests().length]];
    h += '<div class="seg">' + tabs.map(function (t) {
      return '<button class="' + (listTab === t[0] ? "on" : "") + '" data-act="listtab" data-value="' + t[0] + '">' + t[1] + "<br>(" + t[2] + ")</button>";
    }).join("") + "</div>";

    if (listTab === "queue") {
      var q = data.queue.map(byId).filter(Boolean);
      if (!q.length) return h + '<div class="empty">Nothing lined up yet. On any story, tap “+ To record”.</div>';
      var total = q.reduce(function (n, s) { return n + (s.minutes || 0); }, 0);
      h += '<p class="muted">In the order you want to record them. About ' + total + " minutes in all.</p>";
      h += q.map(function (s, i) {
        return '<div class="qitem"><span class="n">' + (i + 1) + '</span><a href="#/story/' + encodeURIComponent(s.id) + '">' + esc(s.title) +
          '<span class="sub">' + esc(whoText(s.ageFit)) + (s.minutes ? " · " + s.minutes + " min" : "") + "</span></a>" +
          '<button class="iconbtn" data-act="q-up" data-id="' + esc(s.id) + '" aria-label="Move up"' + (i === 0 ? " disabled" : "") + ">▲</button>" +
          '<button class="iconbtn" data-act="q-down" data-id="' + esc(s.id) + '" aria-label="Move down"' + (i === q.length - 1 ? " disabled" : "") + ">▼</button>" +
          '<button class="iconbtn" data-act="q-remove" data-id="' + esc(s.id) + '" aria-label="Remove">✕</button></div>';
      }).join("");
      return h;
    }
    if (listTab === "saved") {
      var favs = Object.keys(data.favourites).map(byId).filter(Boolean);
      if (!favs.length) return h + '<div class="empty">No favourites yet. On any story, tap “☆ Favourite”.</div>';
      return h + sorted(favs).map(card).join("");
    }
    if (listTab === "recorded") {
      var recs = Object.keys(data.recorded).map(byId).filter(Boolean)
        .sort(function (a, b) { return data.recorded[b.id] < data.recorded[a.id] ? -1 : 1; });
      if (!recs.length) return h + '<div class="empty">Nothing recorded yet. On a story, tap “Mark recorded” once it\'s done.</div>';
      return h + recs.map(card).join("");
    }
    // requests
    h += '<div class="card form"><label class="f" for="rq-topic">What do they want a story about?</label>' +
      '<input type="text" id="rq-topic" placeholder="e.g. a snowplow and a cat" autocomplete="off">' +
      '<label class="f">Who asked?</label><div class="chips" id="rq-who">' +
      [kid("older"), kid("younger"), "Both girls", "Mom"].map(function (w, i) {
        return '<button class="chip' + (i === 2 ? " on" : "") + '" data-act="rq-who" data-value="' + esc(w) + '">' + esc(w) + "</button>";
      }).join("") + "</div>" +
      '<label class="f" for="rq-date">Date</label><input type="date" id="rq-date" value="' + today() + '">' +
      '<div class="actions"><button class="btn primary wide" data-act="rq-add">Add request</button></div></div>';
    var open = openRequests(), done = data.requests.filter(function (r) { return r.done; });
    h += "<h2>Open (" + open.length + ")</h2>";
    h += open.length ? open.map(function (r) { return requestBlock(r, false); }).join("") : '<div class="empty">No open requests.</div>';
    if (done.length) {
      h += "<h2>Done (" + done.length + ")</h2>" + done.map(function (r) {
        return '<div class="qitem"><a>' + esc(r.topic) + '<span class="sub">' + (r.who ? esc(r.who) + " · " : "") + esc(niceDate(r.date)) + "</span></a>" +
          '<button class="iconbtn" data-act="req-undo" data-id="' + esc(r.id) + '" aria-label="Move back to open">↺</button>' +
          '<button class="iconbtn" data-act="req-del" data-id="' + esc(r.id) + '" aria-label="Delete">✕</button></div>';
      }).join("");
    }
    return h;
  }

  var draft = null;
  function renderAdd(editId) {
    var s = editId ? data.custom.filter(function (c) { return c.id === editId; })[0] : null;
    if (!draft || draft._for !== (editId || "new")) {
      draft = s ? JSON.parse(JSON.stringify(s)) : { title: "", text: "", ageFit: "", scary: "", theme: [], language: "", summary: "" };
      draft._for = editId || "new";
    }
    var h = "<h1>" + (s ? "Edit your story" : "Add your own story") + "</h1>";
    h += '<p class="muted">Paste the text. The app works out the minutes and reading level, then you tap who it\'s for, how scary it is, and the theme.</p>';
    h += '<label class="f" for="ad-title">Title</label><input type="text" id="ad-title" value="' + esc(draft.title) + '" autocomplete="off">';
    h += '<label class="f" for="ad-text">Story text</label><textarea id="ad-text" placeholder="Paste the story here. Leave a blank line between paragraphs.">' + esc(draft.text) + "</textarea>";
    h += '<div class="estimate" id="ad-est">' + estimateText(draft.text) + "</div>";
    h += '<label class="f">1. Who is it for?</label><div class="chips">' +
      [["older", kid("older")], ["younger", kid("younger")], ["both", "Both girls"]].map(function (o) {
        return '<button class="chip big' + (draft.ageFit === o[0] ? " on" : "") + '" data-act="ad-set" data-field="ageFit" data-value="' + o[0] + '">' + esc(o[1]) + "</button>";
      }).join("") + "</div>";
    h += '<label class="f">2. Scary check</label><div class="chips">' +
      [["none", "Nothing scary"], ["mild", "Mild peril"], ["skip-bedtime", "Skip for bedtime"]].map(function (o) {
        return '<button class="chip big' + (draft.scary === o[0] ? " on" : "") + '" data-act="ad-set" data-field="scary" data-value="' + o[0] + '">' + esc(o[1]) + "</button>";
      }).join("") + "</div>";
    h += '<label class="f">3. Theme (tap one or more)</label><div class="chips">' +
      THEMES.map(function (t) {
        return '<button class="chip' + (draft.theme.indexOf(t[0]) >= 0 ? " on" : "") + '" data-act="ad-theme" data-value="' + t[0] + '">' + esc(t[1]) + "</button>";
      }).join("") + "</div>";
    var detected = draft.language || detectLanguage(draft.text);
    h += '<label class="f">Language <span class="muted small">(guessed from the text)</span></label><div class="chips">' +
      [["en", "English"], ["fr", "Français"], ["en+fr", "Both"]].map(function (o) {
        return '<button class="chip' + (detected === o[0] ? " on" : "") + '" data-act="ad-set" data-field="language" data-value="' + o[0] + '">' + o[1] + "</button>";
      }).join("") + "</div>";
    h += '<label class="f" for="ad-summary">What it\'s about <span class="muted small">(optional, one line)</span></label><input type="text" id="ad-summary" value="' + esc(draft.summary) + '" autocomplete="off">';
    h += '<div class="actions"><button class="btn primary wide" data-act="ad-save">' + (s ? "Save changes" : "Save story") + "</button></div>";
    return h;
  }
  function estimateText(t) {
    if (!t || !t.trim()) return "Paste some text to see how long it takes to read aloud.";
    var a = analyse(t);
    return "About <strong>" + a.minutes + " min</strong> to read aloud · " + a.wordCount + " words · Reading level: <strong>" + (a.readingLevel === "medium" ? "Medium" : "Simple") + "</strong>";
  }

  function renderAbout() {
    var nCustom = data.custom.length;
    var h = '<div class="about"><h1>About Story Finder</h1>';
    h += "<p>Helps you find stories at the right age, length and scariness for " + kid("older") + " and " + kid("younger") + ", keep track of what you've recorded, and send a story to Dad Records.</p>";
    h += "<h2>Names</h2>" + namesForm(false);
    h += "<h2>Your privacy</h2>";
    h += "<p><strong>Nothing you do in this app leaves your phone.</strong> There's no account, no sign-in, no tracking and no ads. The app never sends anything over the internet.</p>";
    h += "<p>The only things that ever leave the phone are files you choose to share or save yourself: a story you send to the recorder, or a backup file.</p>";
    h += "<p class='muted small'>The only time the app goes online is when you tap <strong>Get the text</strong> or <strong>Open website</strong> on a Sock Eaters story. It then asks Storyberries for that one story, the same as opening the page in a browser. It sends nothing about you.</p>";
    h += "<h2>Backup</h2>";
    h += "<p>Saves your favourites, recorded list, To record list, requests, hits and your own stories (" + nCustom + ") as one file. Keep it somewhere safe, like your Google Drive or email it to yourself.</p>";
    h += '<div class="actions"><button class="btn primary wide" data-act="backup">Save a backup file</button>' +
      '<button class="btn wide" data-act="restore">Restore from a backup file</button></div>';
    h += '<input type="file" id="restore-file" accept=".json,application/json,text/plain" hidden>';
    h += "<h2>Library</h2><p>" + (window.LIBRARY || []).length + " built-in stories: public-domain classics retold for ages 3 to 8, French versions of three of them, and The Sock Eaters (links only).</p>";
    h += "<p class='muted small'>Version " + APP_VERSION + ". Reading time is worked out at 130 words a minute.</p></div>";
    return h;
  }

  // ---------- Router ----------
  var main = document.getElementById("main");
  var scrollMemo = {};
  var currentRoute = "";
  function route() {
    var hash = location.hash || "#/";
    scrollMemo[currentRoute] = window.scrollY;
    var parts = hash.slice(2).split("/");
    var tab = "find", html;
    if (parts[0] === "story") html = renderStory(decodeURIComponent(parts[1] || ""));
    else if (parts[0] === "lists") { tab = "lists"; html = renderLists(parts[1]); }
    else if (parts[0] === "add") { tab = "add"; html = renderAdd(null); }
    else if (parts[0] === "edit") { tab = "add"; html = renderAdd(decodeURIComponent(parts[1] || "")); }
    else if (parts[0] === "about") { tab = "about"; html = renderAbout(); }
    else html = renderFind();
    main.innerHTML = html;
    document.querySelectorAll("#tabs a").forEach(function (a) { a.classList.toggle("on", a.getAttribute("data-tab") === tab); });
    var y = (hash !== currentRoute && scrollMemo[hash]) || 0;
    currentRoute = hash;
    window.scrollTo(0, hash.indexOf("#/story/") === 0 && !scrollMemo[hash] ? 0 : y);
  }
  function rerender() { var y = window.scrollY; scrollMemo[currentRoute] = y; var r = currentRoute; currentRoute = ""; route(); window.scrollTo(0, y); currentRoute = r; }
  window.addEventListener("hashchange", route);

  // ---------- Getting text for link-only stories ----------
  // Only runs when Dad taps "Get the text". Asks Storyberries' public WordPress
  // feed for that one story and keeps the text on this phone. Nothing is sent
  // except the request for the page itself.
  function htmlToText(html) {
    var doc = new DOMParser().parseFromString("<div>" + html + "</div>", "text/html");
    doc.querySelectorAll("script,style,noscript,figure,img,iframe,audio,video,form,button,svg,.sharedaddy,.jp-relatedposts,[class*=share],[class*=related],[class*=advert],[class*=ad-]").forEach(function (e) { e.remove(); });
    var out = [];
    doc.querySelectorAll("p,h2,h3,h4,li,blockquote").forEach(function (e) {
      if (e.querySelector("p,li")) return;
      var t = (e.textContent || "").replace(/\s+/g, " ").trim();
      if (!t || /^(advertisement|share this|related|click here|listen to|download)/i.test(t)) return;
      out.push(t);
    });
    return out.join("\n\n");
  }
  function cleanPasted(t) {
    t = (t || "").replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").trim();
    if (!/\n\s*\n/.test(t)) t = t.split(/\n+/).join("\n\n"); // single line breaks become paragraphs
    return t.replace(/\n{3,}/g, "\n\n");
  }
  function fetchLinkText(link) {
    var u = new URL(link);
    var slugPart = u.pathname.split("/").filter(Boolean).pop();
    var api = u.origin + "/wp-json/wp/v2/posts?slug=" + encodeURIComponent(slugPart) + "&_fields=title,content";
    return fetch(api, { credentials: "omit", cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("http " + r.status);
      return r.json();
    }).then(function (arr) {
      if (!arr || !arr.length || !arr[0].content) throw new Error("not found");
      var text = htmlToText(arr[0].content.rendered || "");
      if (words(text).length < 80) throw new Error("too short");
      return text;
    });
  }

  // ---------- Export ----------
  function storyExport(s) {
    var o = { format: "dad-stories/story", version: 1, id: s.id, title: s.title, ageFit: s.ageFit || undefined,
      minutes: s.minutes || undefined, wordCount: s.wordCount || undefined, language: s.language || "en",
      theme: s.theme, scary: s.scary || undefined, scaryNote: s.scaryNote || undefined, readingLevel: s.readingLevel || undefined,
      summary: s.summary || undefined, text: s.text, textFr: s.textFr || undefined, source: s.source || undefined,
      author: s.author || undefined, series: s.series || undefined, order: s.order || undefined,
      rights: s.rights || undefined, link: s.link || undefined };
    return JSON.stringify(o, null, 2);
  }
  function safeName(t) { return (t || "Story").replace(/[\\/:*?"<>|]+/g, "").trim().slice(0, 80) || "Story"; }
  function download(name, text, type) {
    var blob = new Blob([text], { type: type || "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function shareOrDownload(shareName, downloadName, text, title, doneMsg) {
    // Chrome's share sheet won't take .json files, so share as .txt (same JSON inside).
    try {
      var file = new File([text], shareName, { type: "text/plain" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        return navigator.share({ files: [file], title: title }).then(function () { toast(doneMsg); })
          .catch(function (e) { if (e && e.name !== "AbortError") { download(downloadName, text); toast("Saved to Downloads instead."); } });
      }
    } catch (e) { /* fall through */ }
    download(downloadName, text);
    toast("Saved to your Downloads folder.");
    return Promise.resolve();
  }

  function backupJson() {
    return JSON.stringify({ format: "story-finder/backup", version: 1, exportedAt: new Date().toISOString(),
      favourites: data.favourites, recorded: data.recorded, hits: data.hits, queue: data.queue,
      requests: data.requests, custom: data.custom, pastedText: data.pastedText, names: KIDS || undefined }, null, 2);
  }
  function restoreFrom(text) {
    var b;
    try { b = JSON.parse(text); } catch (e) { toast("That file isn't a Story Finder backup."); return; }
    if (!b || b.format !== "story-finder/backup") { toast("That file isn't a Story Finder backup."); return; }
    var summary = "This backup from " + niceDate(b.exportedAt) + " has " +
      Object.keys(b.favourites || {}).length + " favourites, " + Object.keys(b.recorded || {}).length + " recorded, " +
      (b.queue || []).length + " to record, " + (b.requests || []).length + " requests and " + (b.custom || []).length + " of your own stories.\n\n" +
      "Restoring replaces what's in the app now. Go ahead?";
    if (!confirm(summary)) return;
    var nd = blankData();
    Object.keys(nd).forEach(function (k) { if (b[k] !== undefined) nd[k] = b[k]; });
    data = nd; save();
    if (b.names && b.names.older && b.names.younger) { KIDS = b.names; localStorage.setItem(NKEY, JSON.stringify(KIDS)); }
    toast("Backup restored."); rerender();
  }

  // ---------- Actions ----------
  document.addEventListener("click", function (ev) {
    var el = ev.target.closest("[data-act]");
    if (!el) return;
    var act = el.getAttribute("data-act"), id = el.getAttribute("data-id"), val = el.getAttribute("data-value");
    switch (act) {
      case "filter": {
        var g = el.getAttribute("data-group");
        if (g === "theme") {
          var i = filters.themes.indexOf(val);
          if (i >= 0) filters.themes.splice(i, 1); else filters.themes.push(val);
        } else if (g === "maxMin") filters.maxMin = Number(val);
        else filters[g] = val;
        saveFilters(); rerender(); break;
      }
      case "reset-filters": filters = Object.assign({}, defaultFilters, { themes: [] }); saveFilters(); rerender(); break;
      case "fav":
        if (data.favourites[id]) delete data.favourites[id]; else data.favourites[id] = today();
        save(); toast(data.favourites[id] ? "Saved to favourites" : "Removed from favourites"); rerender(); break;
      case "rec":
        if (data.recorded[id]) {
          if (!confirm("Unmark this as recorded?")) return;
          delete data.recorded[id];
        } else {
          data.recorded[id] = today();
          var qi = data.queue.indexOf(id); if (qi >= 0) data.queue.splice(qi, 1);
        }
        save(); toast(data.recorded[id] ? "Marked recorded today" : "No longer marked recorded"); rerender(); break;
      case "queue": {
        var k = data.queue.indexOf(id);
        if (k >= 0) data.queue.splice(k, 1); else data.queue.push(id);
        save(); toast(k >= 0 ? "Removed from To record" : "Added to To record (#" + data.queue.length + ")"); rerender(); break;
      }
      case "hit":
        if (data.hits[id]) delete data.hits[id]; else data.hits[id] = today();
        save(); toast(data.hits[id] ? "Marked as a hit. It'll show near the top." : "No longer a hit"); rerender(); break;
      case "lang": storyLang[id] = val; rerender(); break;
      case "send": {
        var s = byId(id); if (!s) return;
        shareOrDownload(safeName(s.title) + ".story.txt", safeName(s.title) + ".story.json", storyExport(s), s.title, "Sent");
        break;
      }
      case "download": { var s2 = byId(id); if (s2) { download(safeName(s2.title) + ".story.json", storyExport(s2)); toast("Saved to your Downloads folder."); } break; }
      case "copy": {
        var s3 = byId(id); if (!s3) return;
        var t = s3.title + "\n\n" + s3.text + (s3.textFr ? "\n\n---\n\n" + s3.textFr : "");
        if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { toast("Story text copied"); }, function () { toast("Couldn't copy on this phone."); });
        break;
      }
      case "fetch-text": {
        var sl = byId(id); if (!sl || !sl.link) return;
        if (!navigator.onLine) { toast("No connection right now. Try again when you have Wi-Fi."); return; }
        el.disabled = true; el.textContent = "Getting the text…";
        fetchLinkText(sl.link).then(function (text) {
          data.pastedText[id] = text; save();
          toast("Got it: " + words(text).length + " words saved on this phone");
          rerender();
        }).catch(function () {
          el.disabled = false; el.textContent = "⤓ Get the text";
          toast("Storyberries didn't hand over the text. Use Open website, copy it, then Paste copied text.");
        });
        break;
      }
      case "clip-paste": {
        if (!navigator.clipboard || !navigator.clipboard.readText) { toast("Long-press in the box below and choose Paste."); return; }
        navigator.clipboard.readText().then(function (t) {
          if (!t || !t.trim()) { toast("Nothing copied yet. Copy the story on the website first."); return; }
          var ta2 = document.getElementById("paste-text");
          ta2.value = cleanPasted(t); ta2.closest("details").open = true;
          toast("Pasted. Check it, then tap Save text.");
        }, function () { toast("Long-press in the box below and choose Paste."); });
        break;
      }
      case "save-paste": {
        var ta = document.getElementById("paste-text");
        var txt = cleanPasted(ta.value || "");
        if (txt) data.pastedText[id] = txt; else delete data.pastedText[id];
        save(); toast(txt ? "Text saved on this phone" : "Text removed"); rerender(); break;
      }
      case "del-custom":
        if (!confirm("Delete this story? This can't be undone.")) return;
        data.custom = data.custom.filter(function (c) { return c.id !== id; });
        ["favourites", "recorded", "hits"].forEach(function (k2) { delete data[k2][id]; });
        data.queue = data.queue.filter(function (x) { return x !== id; });
        save(); toast("Story deleted"); location.hash = "#/"; break;
      case "listtab": location.hash = "#/lists/" + val; break;
      case "q-up": case "q-down": {
        var p = data.queue.indexOf(id), np = act === "q-up" ? p - 1 : p + 1;
        if (p < 0 || np < 0 || np >= data.queue.length) return;
        data.queue.splice(p, 1); data.queue.splice(np, 0, id); save(); rerender(); break;
      }
      case "q-remove": data.queue = data.queue.filter(function (x) { return x !== id; }); save(); rerender(); break;
      case "rq-who":
        document.querySelectorAll("#rq-who .chip").forEach(function (c) { c.classList.toggle("on", c === el); }); break;
      case "rq-add": {
        var topic = (document.getElementById("rq-topic").value || "").trim();
        if (!topic) { toast("Type what the story should be about"); document.getElementById("rq-topic").focus(); return; }
        var whoEl = document.querySelector("#rq-who .chip.on");
        data.requests.unshift({ id: uid(), topic: topic, who: whoEl ? whoEl.getAttribute("data-value") : "", date: document.getElementById("rq-date").value || today(), done: false });
        save(); toast("Request added"); rerender(); break;
      }
      case "req-done": data.requests.forEach(function (r) { if (r.id === id) { r.done = true; r.doneDate = today(); } }); save(); toast("Request marked done"); rerender(); break;
      case "req-undo": data.requests.forEach(function (r) { if (r.id === id) r.done = false; }); save(); rerender(); break;
      case "req-del":
        if (!confirm("Delete this request?")) return;
        data.requests = data.requests.filter(function (r) { return r.id !== id; }); save(); rerender(); break;
      case "ad-set": draft[el.getAttribute("data-field")] = val; rerender(); break;
      case "ad-theme": {
        var ti = draft.theme.indexOf(val); if (ti >= 0) draft.theme.splice(ti, 1); else draft.theme.push(val); rerender(); break;
      }
      case "ad-save": {
        if (!draft.title.trim()) { toast("Give the story a title"); return; }
        if (!draft.text.trim()) { toast("Paste the story text first"); return; }
        if (!draft.ageFit) { toast("Tap who it's for"); return; }
        if (!draft.scary) { toast("Tap the scary check"); return; }
        if (!draft.theme.length) { toast("Tap at least one theme"); return; }
        var a = analyse(draft.text);
        var rec2 = { id: draft.id || "own-" + slug(draft.title) + "-" + uid(), title: draft.title.trim(), text: draft.text.trim(),
          ageFit: draft.ageFit, scary: draft.scary, theme: draft.theme.slice(), language: draft.language || detectLanguage(draft.text),
          summary: (draft.summary || "").trim(), readingLevel: a.readingLevel, rights: "own", source: "Own story",
          added: draft.added || today() };
        var existing = data.custom.findIndex(function (c) { return c.id === rec2.id; });
        if (existing >= 0) data.custom[existing] = rec2; else data.custom.push(rec2);
        save(); draft = null; toast("Story saved"); location.hash = "#/story/" + encodeURIComponent(rec2.id); break;
      }
      case "backup": {
        var name = "story-finder-backup-" + today() + ".json";
        shareOrDownload("story-finder-backup-" + today() + ".txt", name, backupJson(), "Story Finder backup", "Backup shared");
        break;
      }
      case "restore": document.getElementById("restore-file").click(); break;
      case "names-save": {
        var o = (document.getElementById("nm-older").value || "").trim(), yv = (document.getElementById("nm-younger").value || "").trim();
        if (!o || !yv) { toast("Type both names"); return; }
        KIDS = { older: o, younger: yv }; localStorage.setItem(NKEY, JSON.stringify(KIDS));
        toast("Names saved"); rerender(); break;
      }
    }
  });
  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (!draft) return;
    if (t.id === "ad-title") draft.title = t.value;
    if (t.id === "ad-summary") draft.summary = t.value;
    if (t.id === "ad-text") {
      draft.text = t.value;
      document.getElementById("ad-est").innerHTML = estimateText(t.value);
    }
  });
  document.addEventListener("change", function (ev) {
    if (ev.target.id === "restore-file" && ev.target.files[0]) {
      var r = new FileReader();
      r.onload = function () { restoreFrom(String(r.result)); };
      r.readAsText(ev.target.files[0]);
      ev.target.value = "";
    }
  });

  // ---------- Offline ----------
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }

  // Exposed for tests only.
  window.__finder = { htmlToText: htmlToText, cleanPasted: cleanPasted, storyExport: storyExport, backupJson: backupJson, restoreFrom: restoreFrom, analyse: analyse, detectLanguage: detectLanguage, allStories: allStories, matches: matches };

  route();
})();
