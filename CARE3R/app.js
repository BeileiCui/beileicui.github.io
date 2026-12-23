import { bindDemo } from "./demo.js?v=4";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const bib = `@inproceedings{cui2027care3r,
  title = {CARE3R: Contact-Aware Feed-Forward 3D Reconstruction for Surgical Endoscopy},
  author = {Cui, Beilei and Huang, Yiming and Fang, Zhiwei and Tang, Zhiqing and Su, Mingwu and Gao, Huxin and Wang, Guankun and Liu, Changjing and Shao, Liangjing and Bai, Long and Ren, Hongliang},
  booktitle = {International Conference on Learning Representations},
  year = {2027},
  url = {https://arxiv.org/abs/2612.37408}
}`;

function copyCitation() {
  navigator.clipboard?.writeText(bib).catch(() => {});
  const toast = $("#toast");
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 1800);
}
function init() {
  $("#menu").addEventListener("click", () => $(".nav").classList.toggle("open"));
  $$(".nav-links a").forEach((a) => a.addEventListener("click", () => $(".nav").classList.remove("open")));
  $("#copyBib").addEventListener("click", copyCitation);
  $("#copyBib2").addEventListener("click", copyCitation);
  window.addEventListener(
    "scroll",
    () => {
      const max = document.documentElement.scrollHeight - innerHeight;
      $("#progress").style.width = (max ? (scrollY / max) * 100 : 0) + "%";
    },
    { passive: true }
  );
  const observer = new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        if (e.isIntersecting) e.target.classList.add("visible");
      }),
    { threshold: 0.08 }
  );
  $$(".reveal").forEach((el) => observer.observe(el));
  bindDemo();
  bindFilms();
  bindBenchmark();
  const target = $("#outputs");
  const observer3d = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        observer3d.disconnect();
        import("./scene.js?v=6")
          .then(({ bindScene }) => bindScene(target))
          .catch(() => {
            $("#orbitHelp").textContent = "Static preview";
          });
      }
    },
    { rootMargin: "420px" }
  );
  observer3d.observe(target);
}
document.addEventListener("DOMContentLoaded", init);

function bindFilms() {
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  for (const film of $$(".result-film")) {
    const video = film.querySelector("video");
    const button = film.querySelector("button");
    const slider = film.querySelector("input");
    const counter = film.querySelector("output");
    const count = Number(slider.max) + 1;
    const clip = film.querySelector("figcaption span").textContent;
    let playing = !motion.matches;
    let callback;
    const sync = (t) => {
      const n = Math.min(count - 1, Math.floor(t * 12 + 0.001));
      slider.value = n;
      counter.textContent = n + 1 + " / " + count;
    };
    function watch() {
      if (video.paused || !video.requestVideoFrameCallback) return;
      callback = video.requestVideoFrameCallback((_, frame) => {
        sync(frame.mediaTime);
        watch();
      });
    }
    const ensureMedia = () => {
      if (!video.getAttribute("src")) video.src = video.dataset.src;
    };
    const start = () => {
      ensureMedia();
      video.play().catch(() => {});
    };
    video.addEventListener("play", () => {
      button.textContent = "Pause";
      button.setAttribute("aria-label", "Pause " + clip);
      watch();
    });
    video.addEventListener("pause", () => {
      button.textContent = "Play";
      button.setAttribute("aria-label", "Play " + clip);
      if (callback) video.cancelVideoFrameCallback(callback);
    });
    if (!video.requestVideoFrameCallback) video.addEventListener("timeupdate", () => sync(video.currentTime));
    video.addEventListener("seeked", () => sync(video.currentTime));
    button.addEventListener("click", () => {
      playing = video.paused;
      if (playing) start();
      else video.pause();
    });
    slider.addEventListener("input", () => {
      playing = false;
      ensureMedia();
      video.pause();
      const t = (Number(slider.value) + 0.25) / 12;
      video.currentTime = t;
      sync(t);
    });
    new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) video.pause();
        else if (playing) start();
        else ensureMedia();
      },
      { threshold: 0.12 }
    ).observe(film);
  }
}

function bindBenchmark() {
  function group(selector, select) {
    const buttons = $$(selector);
    buttons.forEach((button) => {
      button.addEventListener("click", () => {
        buttons.forEach((item) => item.setAttribute("aria-pressed", item === button));
        select(button);
      });
    });
  }
  group("button[data-measure]", (button) => {
    $$(".measure-example").forEach((example) => {
      example.hidden = example.id !== button.getAttribute("aria-controls");
    });
  });
  group("button[data-domain]", (button) => {
    $(".bench-table").dataset.domain = button.dataset.domain;
  });
  const overlay = $("#sampleOverlay");
  const showSamples = () => $(".measure-box").classList.toggle("samples-hidden", !overlay.checked);
  overlay.addEventListener("change", showSamples);
  showSamples();
  const guide = $("#evaluationGuide");
  const btn = $("#guideButton");
  btn.addEventListener("click", () => {
    guide.hidden = !guide.hidden;
    btn.setAttribute("aria-expanded", !guide.hidden);
    if (!guide.hidden) guide.scrollIntoView({ block: "nearest" });
  });
}
