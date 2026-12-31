import { chapters } from "./chapters.js";
import { icon } from "./icons.js";

const articles = import.meta.glob("./**/index.html", {
  query: "?raw",
  import: "default",
  eager: true,
});

function words(str) {
  return str
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Search the same text visitors read, including subsections, without a request.
function buildIndex() {
  const index = [];
  const template = document.createElement("template");
  for (const page of chapters) {
    template.innerHTML = articles[page.url.replace("/docs/", "./") + "index.html"];
    let section;
    for (const node of template.content.children) {
      if (node.matches("h1,h2")) {
        section = { ...page, name: node.textContent, id: node.id, text: "" };
        index.push(section);
      } else {
        section.text += " " + words(node.textContent);
      }
    }
  }
  return index;
}

export function setupSearch() {
  const dialog = document.querySelector("#search");
  const field = dialog.querySelector("input");
  const results = dialog.querySelector(".matches");
  const trigger = document.querySelector(".find");
  let index;
  let active;
  if (!/Mac|iPhone|iPad/.test(navigator.platform))
    trigger.querySelector("kbd").textContent = "Ctrl K";

  function select(i, scroll) {
    const list = results.querySelectorAll("a");
    if (!list.length) return;
    active = (i + list.length) % list.length;
    for (const item of list) item.classList.toggle("selected", item === list[active]);
    if (scroll) {
      list[active].scrollIntoView({ block: "nearest" });
      dialog.querySelector('[role="status"]').textContent = list[active].innerText;
    }
  }

  function render() {
    const query = words(field.value);
    const terms = query
      .split(" ")
      .filter((term) => !/^(a|the|i|can|do|how|to|my|is|in)$/.test(term));
    function score(section) {
      const name = words(section.name);
      const title = words(section.label);
      let rank = 0,
        local = false;
      for (const term of terms.length ? terms : [query]) {
        if (name.includes(term) || (!section.id && title.includes(term))) {
          rank += name.split(" ").includes(term) ? 8 : 6;
          local = true;
        } else if (section.text.includes(term)) {
          rank += 2;
          local = true;
        } else if (title.includes(term)) rank++;
        else return 0;
      }
      if (!local) return 0;
      return rank + (name.includes(query) ? 6 : 0) + (!section.id ? 1 : 0);
    }
    const matches = query
      ? index
          .map((section) => ({ section, rank: score(section) }))
          .filter((hit) => hit.rank)
          .sort((a, b) => b.rank - a.rank)
          .slice(0, 10)
          .map((hit) => hit.section)
      : index.filter((section) => !section.id);
    results.replaceChildren();
    const message = document.createElement("p");
    message.textContent = !query
      ? "All guides"
      : matches.length
        ? "Search results"
        : "No results. Try “deposit”, “prize” or “ticket”.";
    results.append(message);
    for (const [i, section] of matches.entries()) {
      const link = document.createElement("a");
      link.href = section.url + (section.id ? "#" + section.id : "");
      const title = document.createElement("span");
      title.textContent = section.name;
      const topic = document.createElement("small");
      topic.textContent = section.id ? section.label : section.group;
      title.append(topic);
      link.innerHTML = icon(section.symbol, 20) + icon("next", 17);
      link.lastChild.before(title);
      link.addEventListener("pointerenter", () => select(i, false));
      results.append(link);
    }
    dialog.querySelector('[role="status"]').textContent = matches.length + " results";
    results.scrollTop = 0;
    select(0, false);
  }

  function open() {
    if (document.querySelector("dialog[open]")) return;
    index ??= buildIndex();
    field.value = "";
    render();
    dialog.showModal();
    field.focus();
  }

  trigger.addEventListener("click", open);
  document.addEventListener("keydown", (event) => {
    if (event.target.matches("input,textarea,[contenteditable]")) return;
    if (
      ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") ||
      event.key === "/"
    ) {
      event.preventDefault();
      open();
    }
  });
  field.addEventListener("input", render);
  field.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      results.querySelector("a.selected")?.click();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      select(active + (event.key === "ArrowDown" ? 1 : -1), true);
    }
  });
}
