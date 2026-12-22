import { bindDemo } from "./demo.js?v=3";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const bib = `@inproceedings{cui2027care3r,
  title = {CARE3R: Contact-Aware Feed-Forward 3D Reconstruction for Surgical Endoscopy},
  author = {Cui, Beilei and Huang, Yiming and Fang, Zhiwei and Tang, Zhiqing and Su, Mingwu and Gao, Huxin and Wang, Guankun and Liu, Changjing and Shao, Liangjing and Bai, Long and Ren, Hongliang},
  booktitle = {International Conference on Learning Representations},
  year = {2027}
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
}
document.addEventListener("DOMContentLoaded", init);
