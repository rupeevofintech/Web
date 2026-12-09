(function () {
  "use strict";

  var app = document.getElementById("app");
  var sb = null;
  var S = { tab: "blog", posts: [], ed: null, hook: "", sel: 0, dirty: false, email: "" };

  /* ---------- small helpers ---------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function slugify(t) {
    return String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  }
  function isHttps(u) { return /^https:\/\//i.test(String(u || "").trim()); }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function fmt(iso) {
    if (!iso) return "";
    return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  }

  var toastTimer = null;
  function toast(msg, bad) {
    var old = $(".toast"); if (old) old.remove();
    var t = document.createElement("div");
    t.className = "toast" + (bad ? " bad" : "");
    t.setAttribute("role", "status");
    t.textContent = msg;
    document.body.appendChild(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.remove(); }, bad ? 7000 : 4500);
  }

  window.addEventListener("beforeunload", function (e) {
    if (S.dirty) { e.preventDefault(); e.returnValue = ""; }
  });

  /* ---------- images ---------- */
  function toBlob(file, maxDim) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return Promise.resolve(file);
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        var r = Math.min(1, maxDim / Math.max(img.width, img.height));
        var c = document.createElement("canvas");
        c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(function (b) {
          URL.revokeObjectURL(url);
          if (b) resolve(b); else reject(new Error("Could not convert the image"));
        }, "image/jpeg", 0.85);
      };
      img.onerror = function () { reject(new Error("Could not read this image")); };
      img.src = url;
    });
  }

  function uploadImage(file, folder) {
    return toBlob(file, 1920).then(function (blob) {
      var ext = blob.type === "image/jpeg" ? ".jpg" : ("." + (file.name.split(".").pop() || "img").toLowerCase().replace(/[^a-z0-9]/g, ""));
      var name = folder + "/" + Date.now() + "-" + Math.random().toString(36).slice(2, 8) + ext;
      return sb.storage.from("media").upload(name, blob, { contentType: blob.type || file.type, cacheControl: "31536000", upsert: false })
        .then(function (r) {
          if (r.error) throw r.error;
          return sb.storage.from("media").getPublicUrl(name).data.publicUrl;
        });
    });
  }

  /* ---------- startup ---------- */
  function boot() {
    fetch("/supabase-config.json", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (cfg) {
        if (!cfg.url || !cfg.anonKey || /YOUR/i.test(cfg.url + cfg.anonKey)) {
          app.innerHTML = '<div class="login"><div class="card"><h2>Setup needed</h2><p>Open <b>supabase-config.json</b> in your GitHub repository and paste your Supabase project URL and anon key. Then reload this page.</p></div></div>';
          return;
        }
        var secret = /^sb_secret_/.test(cfg.anonKey);
        try { var parts = cfg.anonKey.split("."); if (parts.length === 3 && JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"))).role === "service_role") secret = true; } catch (x) { /* not a JWT */ }
        if (secret) {
          app.innerHTML = '<div class="login"><div class="card"><h2>Wrong key in supabase-config.json</h2><p>That is a <b>secret</b> key and it is visible to everyone. Remove it from GitHub, put the <b>publishable</b> key there instead, and rotate the secret key in Supabase (Settings → API Keys).</p></div></div>';
          return;
        }
        if (!window.supabase) { app.innerHTML = '<p style="padding:40px;text-align:center">Could not load the admin library. Check your internet and reload.</p>'; return; }
        sb = window.supabase.createClient(cfg.url, cfg.anonKey);
        return sb.auth.getSession().then(function (r) {
          if (r.data && r.data.session) return afterLogin(r.data.session); 
          renderLogin();
        });
      })
      .catch(function (e) { app.innerHTML = '<p style="padding:40px;text-align:center">Could not start: ' + esc(e.message) + '</p>'; });
  }

  function afterLogin(session) {
    S.email = (session.user && session.user.email) || "";
    return sb.rpc("is_admin").then(function (r) {
      if (r.error || r.data !== true) { renderNotAdmin(); return; }
      return loadAll().then(renderDash);
    });
  }

  /* ---------- login screens ---------- */
  function renderLogin(msg) {
    app.innerHTML =
      '<div class="login"><div class="card">' +
      '<div class="brand" style="color:#000;margin-bottom:6px"><i style="color:#fff">₹</i> Rupeevo admin</div>' +
      '<p class="muted" style="margin:4px 0 10px">Sign in to write blogs and web stories.</p>' +
      '<label for="email">Email</label><input id="email" type="email" autocomplete="username">' +
      '<label for="password">Password</label><input id="password" type="password" autocomplete="current-password">' +
      (msg ? '<p class="err" role="alert">' + esc(msg) + '</p>' : "") +
      '<div class="actions"><button class="btn btn-red" id="btn-login" style="width:100%">Sign in</button></div>' +
      '</div></div>';
    var go = function () {
      var email = $("#email").value.trim(), password = $("#password").value;
      if (!email || !password) { renderLogin("Enter your email and password."); return; }
      $("#btn-login").disabled = true;
      sb.auth.signInWithPassword({ email: email, password: password }).then(function (r) {
        if (r.error) { renderLogin("Sign in failed. Check your email and password."); return; }
        return afterLogin(r.data.session);
      });
    };
    $("#btn-login").addEventListener("click", go);
    $("#password").addEventListener("keydown", function (e) { if (e.key === "Enter") go(); });
  }

  function renderNotAdmin() {
    app.innerHTML = '<div class="login"><div class="card"><h2>No access</h2><p>This account (' + esc(S.email) +
      ') is not an admin of this site.</p><div class="actions"><button class="btn btn-black" id="btn-out">Sign out</button></div></div></div>';
    $("#btn-out").addEventListener("click", signOut);
  }

  function signOut() { sb.auth.signOut().then(function () { S.dirty = false; S.ed = null; renderLogin(); }); }

  /* ---------- data ---------- */
  function loadAll() {
    return Promise.all([
      sb.from("posts").select("*").order("updated_at", { ascending: false }),
      sb.from("settings").select("value").eq("key", "deploy_hook").maybeSingle(),
    ]).then(function (res) {
      if (res[0].error) { toast("Could not load posts: " + res[0].error.message, true); }
      S.posts = res[0].data || [];
      S.hook = (res[1].data && res[1].data.value) || "";
    });
  }

  function rebuild(quiet) {
    if (!S.hook) {
      if (!quiet) toast("Saved. Add your deploy hook in Settings so the site updates by itself.", true);
      return;
    }
    fetch(S.hook, { method: "POST", mode: "no-cors" }).then(function () {
      toast("Done. The site is rebuilding and the change will be live in about a minute.");
    }).catch(function () { toast("Saved, but the site could not be asked to rebuild. Check the deploy hook in Settings.", true); });
  }

  /* ---------- dashboard ---------- */
  function topbar() {
    return '<div class="top"><div class="in"><div class="brand"><i>₹</i> Rupeevo admin</div>' +
      '<nav aria-label="Admin">' +
      '<button data-tab="blog" class="' + (S.tab === "blog" ? "on" : "") + '">Blog posts</button>' +
      '<button data-tab="story" class="' + (S.tab === "story" ? "on" : "") + '">Web stories</button>' +
      '<button data-tab="settings" class="' + (S.tab === "settings" ? "on" : "") + '">Settings</button></nav>' +
      '<div class="right"><span>' + esc(S.email) + '</span><button class="btn btn-sm btn-line" id="btn-out">Sign out</button></div></div></div>';
  }

  function bindTop() {
    document.querySelectorAll("[data-tab]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (S.dirty && !confirm("You have unsaved changes. Leave without saving?")) return;
        S.dirty = false; S.ed = null; S.tab = b.getAttribute("data-tab"); renderDash();
      });
    });
    var out = $("#btn-out"); if (out) out.addEventListener("click", signOut);
  }

  function renderDash() {
    S.ed = null;
    if (S.tab === "settings") return renderSettings();
    var kind = S.tab;
    var rows = S.posts.filter(function (p) { return p.kind === kind; });
    var label = kind === "blog" ? "blog post" : "web story";
    var plural = kind === "blog" ? "blog posts" : "web stories";
    var body;
    if (!rows.length) {
      body = '<div class="empty">No ' + plural + ' yet. Click “New ' + label + '” to write your first one.</div>';
    } else {
      body = '<table><thead><tr><th>Title</th><th>Status</th><th>Updated</th><th></th></tr></thead><tbody>' +
        rows.map(function (p) {
          var view = p.status === "published"
            ? ' <a class="btn btn-sm btn-line" target="_blank" rel="noopener" href="/' + (kind === "blog" ? "blog/" : "web-stories/") + esc(p.slug) + '">View</a>' : "";
          return '<tr><td><b>' + esc(p.title) + '</b><br><span class="muted">/' + esc(p.slug) + '</span></td>' +
            '<td><span class="pill ' + esc(p.status) + '">' + esc(p.status) + '</span></td>' +
            '<td>' + esc(fmt(p.updated_at)) + '</td>' +
            '<td style="text-align:right;white-space:nowrap"><button class="btn btn-sm btn-black" data-edit="' + esc(p.id) + '">Edit</button>' + view +
            ' <button class="btn btn-sm btn-danger" data-del="' + esc(p.id) + '">Delete</button></td></tr>';
        }).join("") + '</tbody></table>';
    }
    app.innerHTML = topbar() + '<div class="wrap"><div class="row-between"><h2>' + (kind === "blog" ? "Blog posts" : "Web stories") +
      '</h2><button class="btn btn-red" data-new="' + kind + '">New ' + label + '</button></div>' + body + '</div>';
    bindTop();
    $("[data-new]").addEventListener("click", function () { openEditor(null, kind); });
    document.querySelectorAll("[data-edit]").forEach(function (b) {
      b.addEventListener("click", function () {
        var p = S.posts.filter(function (x) { return x.id === b.getAttribute("data-edit"); })[0];
        openEditor(p, kind);
      });
    });
    document.querySelectorAll("[data-del]").forEach(function (b) {
      b.addEventListener("click", function () {
        var p = S.posts.filter(function (x) { return x.id === b.getAttribute("data-del"); })[0];
        if (!p || !confirm("Delete “" + p.title + "”? This cannot be undone.")) return;
        sb.from("posts").delete().eq("id", p.id).then(function (r) {
          if (r.error) { toast("Could not delete: " + r.error.message, true); return; }
          S.posts = S.posts.filter(function (x) { return x.id !== p.id; });
          renderDash();
          if (p.status === "published") rebuild(); else toast("Deleted.");
        });
      });
    });
  }

  /* ---------- settings ---------- */
  function renderSettings() {
    app.innerHTML = topbar() + '<div class="wrap"><h2>Settings</h2><div class="card" style="margin-top:16px;max-width:760px">' +
      '<h3>Site rebuild link (Vercel deploy hook)</h3>' +
      '<p class="muted">When you publish, the admin uses this link to tell Vercel to rebuild the site. Only you can see it. To get it: Vercel → your project → Settings → Git → Deploy Hooks → create one for the <b>main</b> branch → copy the link.</p>' +
      '<label for="hook">Deploy hook link</label><input id="hook" type="url" placeholder="https://api.vercel.com/v1/integrations/deploy/…" value="' + esc(S.hook) + '">' +
      '<div class="actions"><button class="btn btn-red" id="btn-hook">Save link</button><button class="btn btn-line" id="btn-rebuild">Rebuild site now</button></div></div></div>';
    bindTop();
    $("#btn-hook").addEventListener("click", function () {
      var v = $("#hook").value.trim();
      if (v && !/^https:\/\/api\.vercel\.com\//.test(v)) { toast("This does not look like a Vercel deploy hook link.", true); return; }
      sb.from("settings").upsert({ key: "deploy_hook", value: v }).then(function (r) {
        if (r.error) { toast("Could not save: " + r.error.message, true); return; }
        S.hook = v; toast("Saved.");
      });
    });
    $("#btn-rebuild").addEventListener("click", function () { rebuild(); });
  }

  /* ---------- editor (shared) ---------- */
  function openEditor(p, kind) {
    S.sel = 0; S.dirty = false;
    S.ed = p ? JSON.parse(JSON.stringify(p)) : {
      id: null, kind: kind, slug: "", title: "", description: "", cover_url: "", body: "", slides: kind === "story" ? [blankSlide()] : [],
      cta_text: "", cta_url: "", status: "draft", published_at: null,
    };
    S.ed.cover_url = S.ed.cover_url || ""; S.ed.cta_text = S.ed.cta_text || ""; S.ed.cta_url = S.ed.cta_url || "";
    S.ed.wasPublished = S.ed.status === "published";
    S.ed.slugTouched = !!p;
    if (!Array.isArray(S.ed.slides)) S.ed.slides = [];
    if (kind === "story" && !S.ed.slides.length) S.ed.slides = [blankSlide()];
    kind === "blog" ? renderBlogEditor() : renderStoryEditor();
  }
  function blankSlide() { return { image: "", heading: "", text: "" }; }

  function commonFields() {
    var e = S.ed, base = e.kind === "blog" ? "rupeevo.com/blog/" : "rupeevo.com/web-stories/";
    return '<label for="f-title">Title</label><input id="f-title" type="text" maxlength="120" value="' + esc(e.title) + '">' +
      '<label for="f-slug">Page address <small>(letters, numbers and dashes only)</small></label>' +
      '<div class="slug-row"><span>' + base + '</span><input id="f-slug" type="text" value="' + esc(e.slug) + '"></div>' +
      '<label for="f-desc">Short description for Google <small>(<span id="dcount">' + e.description.length + '</span>/160 is ideal)</small></label>' +
      '<textarea id="f-desc" maxlength="200">' + esc(e.description) + '</textarea>' +
      '<label>Cover image <small>' + (e.kind === "story" ? "(portrait, 720×1280 works best)" : "(wide, 1200×630 works best)") + '</small></label>' +
      '<div class="cover"><img id="cover-prev" alt="" src="' + esc(isHttps(e.cover_url) ? e.cover_url : "data:image/gif;base64,R0lGODlhAQABAAAAACw=") + '">' +
      '<div><input type="file" id="cover-file" accept="image/*"><br><input type="url" id="f-cover" placeholder="or paste an image link (https://…)" style="margin-top:8px;min-width:260px" value="' + esc(e.cover_url) + '"></div></div>';
  }

  function bindCommon() {
    var e = S.ed;
    var dirty = function () { S.dirty = true; };
    $("#f-title").addEventListener("input", function (ev) {
      e.title = ev.target.value; dirty();
      if (!e.slugTouched) { e.slug = slugify(e.title); $("#f-slug").value = e.slug; }
    });
    $("#f-slug").addEventListener("input", function (ev) {
      e.slugTouched = true; e.slug = slugify(ev.target.value); dirty();
    });
    $("#f-slug").addEventListener("blur", function () { $("#f-slug").value = e.slug; });
    $("#f-desc").addEventListener("input", function (ev) {
      e.description = ev.target.value; $("#dcount").textContent = e.description.length; dirty();
    });
    $("#f-cover").addEventListener("input", function (ev) {
      e.cover_url = ev.target.value.trim(); if (isHttps(e.cover_url)) $("#cover-prev").src = e.cover_url; dirty();
    });
    $("#cover-file").addEventListener("change", function (ev) {
      var f = ev.target.files[0]; if (!f) return;
      toast("Uploading image…");
      uploadImage(f, e.kind).then(function (url) {
        e.cover_url = url; $("#f-cover").value = url; $("#cover-prev").src = url; dirty(); toast("Image uploaded.");
      }).catch(function (er) { toast("Upload failed: " + er.message, true); });
    });
    $("#btn-back").addEventListener("click", function () {
      if (S.dirty && !confirm("You have unsaved changes. Leave without saving?")) return;
      S.dirty = false; renderDash();
    });
    $("#btn-draft").addEventListener("click", function () { save(false); });
    $("#btn-publish").addEventListener("click", function () { save(true); });
  }

  function actionsBar() {
    var e = S.ed;
    return '<div class="actions"><button class="btn btn-red" id="btn-publish">' + (e.wasPublished ? "Update published page" : "Publish") +
      '</button><button class="btn btn-line" id="btn-draft">' + (e.wasPublished ? "Unpublish (save as draft)" : "Save draft") +
      '</button><span class="muted">Status: <b>' + esc(e.wasPublished ? "published" : "draft") + '</b></span></div>';
  }

  function validate(publish) {
    var e = S.ed;
    if (!e.title.trim()) return "Add a title.";
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(e.slug)) return "The page address can only have small letters, numbers and dashes.";
    if (!publish) return "";
    if (!e.description.trim()) return "Add a short description before publishing.";
    if (e.cover_url && !isHttps(e.cover_url)) return "The cover image link must start with https://";
    if (e.kind === "blog") {
      var text = e.body.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
      if (text.length < 80) return "The post is too short to publish. Write a little more.";
    } else {
      var filled = e.slides.filter(function (s) { return s.image || s.heading || s.text; });
      if (!filled.length) return "Add at least one slide.";
      if (!isHttps(e.cover_url) && !(filled[0] && isHttps(filled[0].image))) return "Add a cover image (or an image on the first slide).";
      for (var i = 0; i < e.slides.length; i++) if (e.slides[i].image && !isHttps(e.slides[i].image)) return "Slide " + (i + 1) + ": the image link must start with https://";
      if (e.cta_url && !isHttps(e.cta_url)) return "The button link must start with https://";
    }
    return "";
  }

  function save(publish) {
    var e = S.ed;
    if (e.kind === "blog") { var ed = $("#editor"); if (ed) e.body = ed.innerHTML; }
    var problem = validate(publish);
    if (problem) { toast(problem, true); return; }
    if (!publish && e.wasPublished && !confirm("This will take the page off the live site. Continue?")) return;

    var now = new Date().toISOString();
    var status = publish ? "published" : "draft";
    var row = {
      kind: e.kind, slug: e.slug, title: e.title.trim(), description: e.description.trim(),
      cover_url: e.cover_url || null, body: e.kind === "blog" ? e.body : "",
      slides: e.kind === "story" ? e.slides : [], cta_text: e.cta_text || null, cta_url: e.cta_url || null,
      status: status, published_at: status === "published" ? (e.published_at || now) : e.published_at, updated_at: now,
    };
    var q = e.id ? sb.from("posts").update(row).eq("id", e.id).select().single() : sb.from("posts").insert(row).select().single();
    $("#btn-publish").disabled = true; $("#btn-draft").disabled = true;
    q.then(function (r) {
      if (r.error) {
        $("#btn-publish").disabled = false; $("#btn-draft").disabled = false;
        toast(r.error.code === "23505" ? "That page address is already used. Change it a little." : "Could not save: " + r.error.message, true);
        return;
      }
      var wasLive = e.wasPublished;
      var saved = r.data;
      e.id = saved.id; e.published_at = saved.published_at; e.wasPublished = saved.status === "published"; e.status = saved.status;
      S.dirty = false;
      S.posts = [saved].concat(S.posts.filter(function (x) { return x.id !== saved.id; }));
      if (publish || wasLive) { rebuild(); } else { toast("Draft saved."); }
      e.kind === "blog" ? renderBlogEditor(true) : renderStoryEditor(true);
    });
  }

  /* ---------- blog editor ---------- */
  function renderBlogEditor(keep) {
    var e = S.ed;
    app.innerHTML = topbar() + '<div class="wrap"><div class="row-between"><h2>' + (e.id ? "Edit blog post" : "New blog post") +
      '</h2><button class="btn btn-line" id="btn-back">← Back to list</button></div><div class="card">' + commonFields() +
      '<label>Post</label><div class="toolbar" role="toolbar" aria-label="Formatting">' +
      '<button data-cmd="h2" title="Big heading">H2</button><button data-cmd="h3" title="Small heading">H3</button><button data-cmd="p" title="Normal text">¶</button>' +
      '<button data-cmd="bold" title="Bold"><b>B</b></button><button data-cmd="italic" title="Italic"><i>I</i></button>' +
      '<button data-cmd="ul" title="Bullet list">• List</button><button data-cmd="ol" title="Numbered list">1. List</button>' +
      '<button data-cmd="quote" title="Quote">❝</button><button data-cmd="link" title="Add link">Link</button><button data-cmd="unlink" title="Remove link">Unlink</button>' +
      '<button data-cmd="image" title="Add picture">Picture</button><button data-cmd="clear" title="Clear formatting">Clear</button>' +
      '<input type="file" id="img-file" accept="image/*" hidden></div>' +
      '<div class="editor" id="editor" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Post body"></div>' +
      '<div class="help">Tip: use H2 for section headings. Pictures are uploaded to your own storage. Pasted text is added without its old formatting.</div>' +
      actionsBar() + '</div></div>';
    $("#editor").innerHTML = e.body || "<p><br></p>";
    bindTop(); bindCommon();
    var editor = $("#editor");
    editor.addEventListener("input", function () { e.body = editor.innerHTML; S.dirty = true; });
    editor.addEventListener("paste", function (ev) {
      ev.preventDefault();
      var t = (ev.clipboardData || window.clipboardData).getData("text/plain");
      document.execCommand("insertText", false, t);
    });
    document.querySelectorAll("[data-cmd]").forEach(function (b) {
      b.addEventListener("mousedown", function (ev) { ev.preventDefault(); });
      b.addEventListener("click", function () {
        var c = b.getAttribute("data-cmd");
        editor.focus();
        if (c === "h2" || c === "h3" || c === "p") document.execCommand("formatBlock", false, c);
        else if (c === "quote") document.execCommand("formatBlock", false, "blockquote");
        else if (c === "bold") document.execCommand("bold");
        else if (c === "italic") document.execCommand("italic");
        else if (c === "ul") document.execCommand("insertUnorderedList");
        else if (c === "ol") document.execCommand("insertOrderedList");
        else if (c === "unlink") document.execCommand("unlink");
        else if (c === "clear") document.execCommand("removeFormat");
        else if (c === "link") {
          var u = prompt("Paste the link (https://…)");
          if (u && /^(https?:\/\/|mailto:|tel:|\/)/i.test(u.trim())) document.execCommand("createLink", false, u.trim());
        } else if (c === "image") { $("#img-file").click(); }
        e.body = editor.innerHTML; S.dirty = true;
      });
    });
    $("#img-file").addEventListener("change", function (ev) {
      var f = ev.target.files[0]; if (!f) return;
      toast("Uploading picture…");
      uploadImage(f, "blog").then(function (url) {
        editor.focus(); document.execCommand("insertImage", false, url);
        e.body = editor.innerHTML; S.dirty = true; toast("Picture added.");
      }).catch(function (er) { toast("Upload failed: " + er.message, true); });
      ev.target.value = "";
    });
  }

  /* ---------- story editor ---------- */
  function slideCard(s, i) {
    var thumb = isHttps(s.image) ? s.image : "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
    return '<div class="slide-card' + (i === S.sel ? " sel" : "") + '" data-i="' + i + '">' +
      '<div class="slide-head"><b>Slide ' + (i + 1) + '</b><span>' +
      '<button class="btn btn-sm btn-line" data-act="up"' + (i === 0 ? " disabled" : "") + ' aria-label="Move up">↑</button> ' +
      '<button class="btn btn-sm btn-line" data-act="down"' + (i === S.ed.slides.length - 1 ? " disabled" : "") + ' aria-label="Move down">↓</button> ' +
      '<button class="btn btn-sm btn-danger" data-act="del">Delete</button></span></div>' +
      '<div class="slide-body"><img class="thumb" alt="" src="' + esc(thumb) + '"><div>' +
      '<input type="file" accept="image/*" data-act="upload" style="margin-bottom:8px">' +
      '<input type="text" data-f="image" placeholder="or paste image link (https://…)" value="' + esc(s.image) + '">' +
      '<input type="text" data-f="heading" maxlength="70" placeholder="Heading (short)" value="' + esc(s.heading) + '">' +
      '<textarea data-f="text" maxlength="200" placeholder="Text (1 or 2 short lines)">' + esc(s.text) + '</textarea>' +
      '</div></div></div>';
  }

  function previewHtml() {
    var e = S.ed, s = e.slides[S.sel] || blankSlide();
    var dots = e.slides.map(function (_, i) { return '<i class="' + (i <= S.sel ? "on" : "") + '"></i>'; }).join("");
    return '<div class="phone">' + (isHttps(s.image) ? '<img alt="" src="' + esc(s.image) + '">' : "") +
      '<div class="shade"></div><div class="dots">' + dots + '</div><div class="txt">' +
      (S.sel === 0 ? '<span class="tag">Rupeevo</span>' : "") +
      (s.heading ? '<h4>' + esc(s.heading) + '</h4>' : "") + (s.text ? '<p>' + esc(s.text) + '</p>' : "") + '</div></div>';
  }

  function renderStoryEditor() {
    var e = S.ed;
    app.innerHTML = topbar() + '<div class="wrap"><div class="row-between"><h2>' + (e.id ? "Edit web story" : "New web story") +
      '</h2><button class="btn btn-line" id="btn-back">← Back to list</button></div><div class="two"><div class="card">' + commonFields() +
      '<label>Slides <small>(Google recommends at least 4)</small></label><div id="slides"></div>' +
      '<button class="btn btn-black btn-sm" id="btn-add">+ Add slide</button>' +
      '<label for="f-cta-text">Last slide button <small>(optional)</small></label>' +
      '<input id="f-cta-text" type="text" maxlength="30" placeholder="Button text, e.g. Check your EMI" value="' + esc(e.cta_text) + '">' +
      '<input id="f-cta-url" type="url" placeholder="Button link (https://rupeevo.com/emi-calculator)" style="margin-top:8px" value="' + esc(e.cta_url) + '">' +
      '<div class="help">Use tall (portrait) pictures, about 720×1280. Keep text short so it is easy to read on a phone.</div>' +
      actionsBar() + '</div><div class="phone-wrap"><div id="preview">' + previewHtml() + '</div>' +
      '<p class="muted" style="text-align:center">Preview of the selected slide</p></div></div></div>';
    bindTop(); bindCommon();
    drawSlides();
    $("#btn-add").addEventListener("click", function () {
      e.slides.push(blankSlide()); S.sel = e.slides.length - 1; S.dirty = true; drawSlides(); refreshPreview();
    });
    $("#f-cta-text").addEventListener("input", function (ev) { e.cta_text = ev.target.value; S.dirty = true; });
    $("#f-cta-url").addEventListener("input", function (ev) { e.cta_url = ev.target.value.trim(); S.dirty = true; });
  }

  function refreshPreview() { var p = $("#preview"); if (p) p.innerHTML = previewHtml(); }

  function drawSlides() {
    var e = S.ed, box = $("#slides");
    box.innerHTML = e.slides.map(slideCard).join("");
    box.querySelectorAll(".slide-card").forEach(function (card) {
      var i = Number(card.getAttribute("data-i"));
      card.addEventListener("focusin", function () {
        if (S.sel !== i) { S.sel = i; box.querySelectorAll(".slide-card").forEach(function (c) { c.classList.toggle("sel", Number(c.getAttribute("data-i")) === i); }); refreshPreview(); }
      });
      card.querySelectorAll("[data-f]").forEach(function (inp) {
        inp.addEventListener("input", function () {
          e.slides[i][inp.getAttribute("data-f")] = inp.value; S.dirty = true;
          if (inp.getAttribute("data-f") === "image" && isHttps(inp.value)) card.querySelector(".thumb").src = inp.value;
          refreshPreview();
        });
      });
      card.querySelectorAll("[data-act]").forEach(function (b) {
        var act = b.getAttribute("data-act");
        if (act === "upload") {
          b.addEventListener("change", function (ev) {
            var f = ev.target.files[0]; if (!f) return;
            toast("Uploading image…");
            uploadImage(f, "story").then(function (url) {
              e.slides[i].image = url; S.sel = i; S.dirty = true; drawSlides(); refreshPreview(); toast("Image uploaded.");
            }).catch(function (er) { toast("Upload failed: " + er.message, true); });
          });
          return;
        }
        b.addEventListener("click", function () {
          if (act === "del") {
            if (e.slides.length === 1) { toast("A story needs at least one slide.", true); return; }
            e.slides.splice(i, 1); S.sel = Math.max(0, Math.min(S.sel, e.slides.length - 1));
          } else if (act === "up" && i > 0) {
            e.slides.splice(i - 1, 0, e.slides.splice(i, 1)[0]); S.sel = i - 1;
          } else if (act === "down" && i < e.slides.length - 1) {
            e.slides.splice(i + 1, 0, e.slides.splice(i, 1)[0]); S.sel = i + 1;
          }
          S.dirty = true; drawSlides(); refreshPreview();
        });
      });
    });
  }

  boot();
})();
