// The published counts stay visible if GitHub is unreachable or rate-limited.
const byOwner = new Map();
for (const badge of document.querySelectorAll(".repo-stars[data-repository]")) {
  const [owner] = badge.dataset.repository.split("/");
  if (!byOwner.has(owner)) byOwner.set(owner, []);
  byOwner.get(owner).push(badge);
}

async function refreshStars(owner, badges) {
  const url = `https://api.github.com/users/${encodeURIComponent(owner)}/repos?per_page=100&sort=pushed`;
  try {
    const response = await fetch(url, { credentials: "omit" });
    if (!response.ok) return;
    const repos = await response.json();
    const counts = new Map(repos.map((repo) => [repo.full_name, repo.stargazers_count]));
    for (const badge of badges) {
      const count = counts.get(badge.dataset.repository);
      if (!Number.isSafeInteger(count) || count < 0) continue;
      badge.querySelector(".repo-count").textContent = count;
      badge.title = "GitHub stars";
    }
  } catch {
    // Leave the dated snapshot in place.
  }
}

for (const [owner, badges] of byOwner) refreshStars(owner, badges);
