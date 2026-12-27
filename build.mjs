// Static site generator: content/*.md -> HTML. Zero dependencies.
// Usage: node build.mjs
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";

const SITE = "bn-d";
const NAV = [
  ["Projects", "/projects/"],
  ["Publications", "/publications/"],
];

// Versioned URL, so a cached old asset is never paired with a newer page.
const asset = (f) => `/assets/${f}?v=${createHash("sha256").update(readFileSync(`assets/${f}`)).digest("hex").slice(0, 8)}`;

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function frontmatter(src) {
  const m = src.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return [{}, src];
  const data = {};
  for (const line of m[1].split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) data[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return [data, m[2]];
}

// Inline markdown: code, links, bold, italic.
function inline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(`<code>${esc(c)}</code>`) - 1}\u0000`);
  s = esc(s);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => {
    const ext = /^https?:/.test(u);
    return `<a href="${u}"${ext ? ' target="_blank" rel="noopener"' : ""}>${t}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/\*([^*]+)\*/g, "<em>$1</em>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[i]);
}

// Block markdown: headings, bullet lists, paragraphs.
function markdown(src) {
  const out = [];
  for (const block of src.trim().split(/\n{2,}/)) {
    const lines = block.split("\n");
    if (lines.every((l) => /^[-*] /.test(l))) {
      out.push("<ul>" + lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join("") + "</ul>");
    } else if (/^#{1,6} /.test(block)) {
      const n = block.match(/^#+/)[0].length;
      out.push(`<h${n}>${inline(block.replace(/^#+ /, ""))}</h${n}>`);
    } else {
      out.push(`<p>${inline(lines.join(" "))}</p>`);
    }
  }
  // Items separated by blank lines still belong to one list.
  return out.join("\n").replace(/<\/ul>\n<ul>/g, "");
}

const logo = readFileSync("assets/logo.svg", "utf8")
  .replace(/<\?xml[^>]*>/, "")
  .replace(' stroke="#fff"', ' stroke="currentColor"')
  .replace(/<title>.*?<\/title>\s*/, "")
  .replace(' role="img" aria-label="BD"', ' aria-hidden="true"')
  .trim();

const fullTitle = (title) => (title ? `${title} – ${SITE}` : SITE);

function page({ path, title, desc, body }) {
  const t = fullTitle(title);
  const nav = NAV.map(([label, href]) => {
    const cur = path.startsWith(href) ? ' aria-current="page"' : "";
    return `<a href="${href}"${cur}>${label}</a>`;
  }).join("");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#000000">
<title>${esc(t)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="icon" href="${asset("favicon.svg")}" type="image/svg+xml">
<link rel="stylesheet" href="${asset("style.css")}">
<script src="${asset("hero.js")}" defer></script>
<script src="${asset("modal.js")}" defer></script>
</head>
<body data-title="${SITE}">
<canvas id="hero" data-map="${asset("moon.jpg")}" aria-hidden="true"></canvas>
<header class="bar">
<a class="logo" href="/" aria-label="BD – home">${logo}</a>
<nav>${nav}</nav>
</header>
${body}
</body>
</html>
`;
}

// A modal: title bar with a close button, and a body. It is open in the HTML of
// its own URL; assets/modal.js handles opening and closing in place.
const modal = ({ path, title, body }, open) => `<dialog class="window" data-path="${path}" data-title="${esc(fullTitle(title))}" aria-label="${esc(title)}"${open ? " open" : ""}>
<div class="window-frame">
<header class="titlebar"><h2>${esc(title)}</h2><a class="close" href="/" aria-label="Close"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 1l8 8M9 1l-8 8"/></svg></a></header>
<div class="window-body" tabindex="0">${body}</div>
</div>
</dialog>`;

function write(path, html) {
  const file = path === "/" ? "index.html" : `${path.slice(1)}index.html`;
  if (path !== "/") mkdirSync(path.slice(1), { recursive: true });
  writeFileSync(file, html);
  console.log("wrote", file);
}

const read = (p) => frontmatter(readFileSync(p, "utf8"));

const modals = [];

// Projects
{
  const items = readdirSync("content/projects").filter((f) => f.endsWith(".md")).sort().map((f) => {
    const [fm, md] = read(`content/projects/${f}`);
    return `<li><a class="card" href="${esc(fm.url)}" target="_blank" rel="noopener">
<h3>${esc(fm.title)}</h3>
<div class="desc">${markdown(md)}</div>
<span class="arrow" aria-hidden="true">↗</span>
</a></li>`;
  });
  modals.push({ path: "/projects/", title: "Projects", desc: "Open source projects by Boning D.", body: `<ul class="cards">\n${items.join("\n")}\n</ul>` });
}

// Publications
{
  const [fm, md] = read("content/publications.md");
  modals.push({ path: "/publications/", title: fm.title, desc: "Publications by Boning D.", body: `<div class="prose">${markdown(md)}</div>` });
}

// Every page is the front page plus both modals; only the open one differs.
{
  const [fm, md] = read("content/index.md");
  const front = `<main class="intro">
<h1>${esc(fm.name)}</h1>
<p class="meta">${esc(fm.role)} <span>·</span> ${esc(fm.location)}</p>
<div class="links">${markdown(md)}</div>
</main>`;
  const home = { path: "/", desc: `${fm.name} – ${fm.role}, ${fm.location}` };
  for (const p of [home, ...modals]) {
    const body = [front, ...modals.map((m) => modal(m, m === p))].join("\n");
    write(p.path, page({ ...p, body }));
  }
}
