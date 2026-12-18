// droplaunch.gg: the menu on small screens, the feature tabs, the screenshot viewer, the video,
// and the releases from GitHub (the download box and the changelog). Everything works without
// it; it only adds to the page.
(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const el = (tag, { dataset, ...props } = {}, ...kids) => {
    const node = Object.assign(document.createElement(tag), props);
    Object.assign(node.dataset, dataset);
    node.append(...kids.flat().filter((k) => k != null && k !== false));
    return node;
  };

  // The menu on small screens.
  const top = $(".top");
  const menu = $(".menu-btn");
  if (top && menu) {
    const set = (open) => {
      top.classList.toggle("open", open);
      menu.setAttribute("aria-expanded", String(open));
    };
    menu.addEventListener("click", () => set(!top.classList.contains("open")));
    $$(".nav a").forEach((a) => a.addEventListener("click", () => set(false)));
    document.addEventListener("keydown", (e) => e.key === "Escape" && set(false));
  }

  // Feature tabs: one part at a time (without this script they all show, one under the other).
  for (const list of $$('[role="tablist"].ftabs')) {
    const tabs = $$('[role="tab"]', list);
    const panels = tabs.map((t) => document.getElementById(t.getAttribute("aria-controls")));
    const select = (i, focus = false) => {
      tabs.forEach((t, n) => {
        const on = n === i;
        t.setAttribute("aria-selected", String(on));
        t.tabIndex = on ? 0 : -1;
        panels[n].hidden = !on;
      });
      if (focus) tabs[i].focus({ preventScroll: true });
      // On a narrow screen the tabs scroll sideways: the picked one comes into view (the page stays put).
      const t = tabs[i];
      if (t.offsetLeft < list.scrollLeft) list.scrollLeft = t.offsetLeft - 8;
      else if (t.offsetLeft + t.offsetWidth > list.scrollLeft + list.clientWidth) list.scrollLeft = t.offsetLeft + t.offsetWidth - list.clientWidth + 8;
    };
    tabs.forEach((t, i) => t.addEventListener("click", () => select(i)));
    list.addEventListener("keydown", (e) => {
      const at = tabs.indexOf(document.activeElement);
      if (at < 0) return;
      const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      select((to + tabs.length) % tabs.length, true);
    });
    select(Math.max(0, tabs.findIndex((t) => t.getAttribute("aria-selected") === "true")));
  }

  // Screenshots open large: arrows and swipes go through the ones next to it (its gallery), Esc closes.
  const box = $("#lightbox");
  if (box) {
    const img = $("img", box);
    const caption = $(".caption", box);
    const prev = $(".prev", box);
    const next = $(".next", box);
    let group = [];
    let at = 0;
    const show = (i) => {
      at = (i + group.length) % group.length;
      const s = group[at];
      img.src = s.dataset.shot;
      img.alt = $("img", s)?.alt ?? "";
      caption.textContent = s.dataset.caption || img.alt;
      prev.hidden = next.hidden = group.length < 2;
    };
    document.addEventListener("click", (e) => {
      const s = e.target.closest?.("[data-shot]");
      if (!s) return;
      const gallery = s.closest("[data-gallery]");
      group = gallery ? $$("[data-shot]", gallery) : [s];
      show(group.indexOf(s));
      box.showModal();
    });
    prev.addEventListener("click", () => show(at - 1));
    next.addEventListener("click", () => show(at + 1));
    $(".close", box).addEventListener("click", () => box.close());
    // A click beside the picture closes it.
    box.addEventListener("click", (e) => {
      if (e.target === box || e.target.classList.contains("stage")) box.close();
    });
    box.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") show(at - 1);
      if (e.key === "ArrowRight") show(at + 1);
    });
    let x0 = null;
    box.addEventListener("touchstart", (e) => (x0 = e.touches[0].clientX), { passive: true });
    box.addEventListener("touchend", (e) => {
      if (x0 === null || group.length < 2) return;
      const dx = e.changedTouches[0].clientX - x0;
      if (Math.abs(dx) > 50) show(at + (dx < 0 ? 1 : -1));
      x0 = null;
    });
    box.addEventListener("close", () => img.removeAttribute("src"));
  }

  // The video: YouTube's player (its no-cookie address) only once it's played.
  for (const link of $$("[data-video]")) {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      const frame = el("iframe", {
        src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(link.dataset.video)}?autoplay=1&rel=0`,
        title: "DropLaunch video",
        allow: "autoplay; encrypted-media; picture-in-picture; fullscreen",
        referrerPolicy: "strict-origin-when-cross-origin",
      });
      link.replaceWith(frame);
      frame.focus();
    });
  }

  // How it works: its little pictures move once they're on screen.
  const flow = $(".flow");
  if (flow && "IntersectionObserver" in window) {
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      flow.classList.add("seen");
      seen.disconnect();
    }, { threshold: 0.35 });
    seen.observe(flow);
  } else flow?.classList.add("seen");

  // Windows over the page (the changelog): links with data-open open them, Esc and a click beside close.
  for (const opener of $$("[data-open]")) {
    const dialog = document.getElementById(opener.dataset.open);
    if (!dialog?.showModal) continue;
    opener.addEventListener("click", (e) => {
      e.preventDefault();
      dialog.showModal();
      if (dialog.id === "changelog") releases.load();
    });
  }
  for (const dialog of $$("dialog.modal")) {
    $$("[data-close]", dialog).forEach((b) => b.addEventListener("click", () => dialog.close()));
    dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());
  }

  // ---------------------------------------------------------------- releases
  // From GitHub's API, kept for an hour in this tab (GitHub allows 60 requests an hour without
  // an account): the latest one's version, size, date and highlights, and every version's changes.
  const KEY = "droplaunch-releases";
  const API = "https://api.github.com/repos/tedpommes/DropLaunch/releases?per_page=8";
  const fields = $$("[data-release]");
  const releases = {
    list: null,
    pending: null,
    load() {
      if (this.list) return Promise.resolve(this.list);
      if (this.pending) return this.pending;
      try {
        const saved = JSON.parse(sessionStorage.getItem(KEY) || "null");
        if (saved && Date.now() - saved.at < 3600e3) return Promise.resolve((this.list = saved.list)).then(fill);
      } catch {}
      this.pending = fetch(API, { headers: { Accept: "application/vnd.github+json" } })
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((all) => {
          this.list = all
            .filter((r) => !r.draft && !r.prerelease)
            .map((r) => ({ tag: r.tag_name, date: r.published_at, url: r.html_url, body: r.body || "", exe: (r.assets || []).find((a) => a.name === "DropLaunch.exe")?.size ?? null }));
          try {
            sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), list: this.list }));
          } catch {}
          return fill(this.list);
        })
        .catch(() => failed());
      return this.pending;
    },
  };
  if (fields.length) releases.load();

  const version = (tag) => tag.replace(/^v(?=\d)/i, "V");
  const longDate = (iso) => (iso ? new Intl.DateTimeFormat("en", { dateStyle: "long" }).format(new Date(iso)) : "");

  function fill(list) {
    const latest = list[0];
    if (!latest) return failed();
    const notes = parse(latest.body);
    const values = { version: version(latest.tag), size: latest.exe ? `${(latest.exe / 1024 / 1024).toFixed(1)} MB` : "", date: longDate(latest.date) };
    for (const field of fields) {
      const name = field.dataset.release;
      if (name === "highlights") {
        const titles = notes.groups.flatMap((g) => g.items.map((i) => i.title)).filter(Boolean);
        const shown = titles.slice(0, 6);
        field.replaceChildren(
          ...shown.map((t) => el("li", {}, ...inline(t))),
          el("li", { className: "more" }, el("button", { type: "button", textContent: titles.length > shown.length ? `+${titles.length - shown.length} more` : "See all changes", onclick: () => $("#changelog")?.showModal() })),
        );
      } else if (name === "timeline") {
        field.replaceChildren(...list.map((r, i) => release(r, i === 0)));
      } else if (values[name]) {
        field.textContent = values[name];
      }
      field.closest("[data-release-hide]")?.removeAttribute("hidden");
    }
    return list;
  }

  function failed() {
    const timeline = $('[data-release="timeline"]');
    timeline?.replaceChildren(el("p", { className: "loading" }, "GitHub didn't answer just now. ", el("a", { href: "https://github.com/tedpommes/DropLaunch/releases", rel: "noopener", textContent: "See the releases there" }), "."));
    return [];
  }

  /** One version in the changelog: open for the newest, folded for the rest. */
  function release(r, latest) {
    const notes = parse(r.body);
    const count = notes.groups.reduce((n, g) => n + g.items.length, 0);
    const details = el(
      "details",
      { className: `release${latest ? " latest" : ""}`, open: latest },
      el(
        "summary",
        {},
        el("h3", { textContent: version(r.tag) }),
        latest ? el("span", { className: "tag-latest", textContent: "Latest" }) : null,
        el("span", { className: "date", textContent: longDate(r.date) }),
        count ? el("span", { className: "count", textContent: `${count} change${count === 1 ? "" : "s"}` }) : null,
      ),
      notes.groups.map((g) =>
        el(
          "div",
          { className: "rel-group", dataset: { tone: tone(g.title) } },
          g.title ? el("h4", {}, ...inline(g.title)) : null,
          g.text.map((t) => el("p", {}, ...inline(t))),
          g.items.length ? el("ul", { className: "rel-items" }, g.items.map((i) => el("li", {}, i.title ? el("span", { className: "t" }, ...inline(i.title)) : null, ...inline(i.text)))) : null,
        ),
      ),
      notes.cut ? el("p", { className: "rel-more" }, "More for add-on makers ", el("a", { href: r.url, rel: "noopener", target: "_blank", textContent: "in the release on GitHub" }), ".") : null,
    );
    return details;
  }

  const tone = (title) => (/add-?on/i.test(title) ? "addons" : /fix/i.test(title) ? "fixes" : /other/i.test(title) ? "other" : "main");

  /**
   * Release notes as groups: "### Title" starts one, "- " lines are its items ("**Title**: text"
   * gives the item a title), other lines its text. From a "---" line on it's for add-on makers
   * (tables, code), so it stops there; tables and code blocks are left out anywhere.
   */
  function parse(body) {
    const groups = [];
    let group = null;
    let fence = false;
    let cut = false;
    let blank = true;
    for (const raw of body.replace(/\r/g, "").split("\n")) {
      const line = raw.trim();
      if (line.startsWith("```")) {
        fence = !fence;
        continue;
      }
      if (!line) blank = true;
      if (fence || !line || line.startsWith("|")) continue;
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
        cut = true;
        break;
      }
      const head = line.match(/^#{1,4}\s+(.*)$/);
      const after = blank;
      blank = false;
      if (head) {
        groups.push((group = { title: head[1], items: [], text: [] }));
        continue;
      }
      if (!group) groups.push((group = { title: "", items: [], text: [] }));
      const item = line.match(/^[-*]\s+(.*)$/);
      if (item) {
        const titled = item[1].match(/^\*\*(.+?)\*\*\s*[:—–-]?\s*(.*)$/);
        group.items.push(titled ? { title: titled[1], text: titled[2].replace(/^[a-z]/, (c) => c.toUpperCase()) } : { title: "", text: item[1] });
      } else if (group.items.length && !after) {
        // A line that goes on from the item above it.
        const last = group.items[group.items.length - 1];
        last.text = `${last.text} ${line}`;
      } else group.text.push(line);
    }
    return { groups: groups.filter((g) => g.items.length || g.text.length), cut };
  }

  /** **bold**, `code` and [links](https://…) as such; anything else stays text. */
  function inline(text) {
    const out = [];
    const re = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
    let last = 0;
    let m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push(document.createTextNode(text.slice(last, m.index)));
      if (m[1] != null) out.push(el("b", {}, ...inline(m[1])));
      else if (m[2] != null) out.push(el("code", { textContent: m[2] }));
      else if (/^https:\/\//.test(m[4])) out.push(el("a", { href: m[4], rel: "noopener", target: "_blank" }, ...inline(m[3])));
      else out.push(...inline(m[3]));
      last = re.lastIndex;
    }
    if (last < text.length) out.push(document.createTextNode(text.slice(last)));
    return out;
  }
})();
