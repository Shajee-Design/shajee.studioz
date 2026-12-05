(() => {
  const FRAME_COUNT = 96;
  const FRAME_DIR = "frames";
  const FRAME_PREFIX = "frame_";
  const FRAME_EXT = ".jpg";
  const EASE_SPEED = 12;

  const canvas = document.getElementById("sequence-canvas");
  const ctx = canvas ? canvas.getContext("2d", { alpha: false }) : null;
  const bgSequence = document.querySelector(".bg-sequence");
  const heroStage = document.getElementById("hero");
  const header = document.querySelector(".site-header");
  const scrollCue = document.querySelector(".scroll-cue");

  const prefersReducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;

  /* =========================================================
     1. 96-Frame Scroll-Driven Portrait Background
     ========================================================= */
  if (canvas && ctx && heroStage) {
    const frames = new Array(FRAME_COUNT);
    const loaded = new Array(FRAME_COUNT).fill(false);

    let targetProgress = 0;
    let currentProgress = 0;
    let lastDrawnIndex = -1;
    let lastTimestamp = 0;
    let rafId = null;
    let viewportWidth = 0;
    let viewportHeight = 0;

    const getFrameUrl = (index) => {
      const number = String(index + 1).padStart(4, "0");
      return `${FRAME_DIR}/${FRAME_PREFIX}${number}${FRAME_EXT}`;
    };

    const findNearestLoadedIndex = (desiredIndex) => {
      if (loaded[desiredIndex]) return desiredIndex;

      for (let offset = 1; offset < FRAME_COUNT; offset++) {
        const backward = desiredIndex - offset;
        if (backward >= 0 && loaded[backward]) return backward;

        const forward = desiredIndex + offset;
        if (forward < FRAME_COUNT && loaded[forward]) return forward;
      }
      return -1;
    };

    const drawCoverImage = (img) => {
      const imgWidth = img.naturalWidth || img.width;
      const imgHeight = img.naturalHeight || img.height;
      if (!imgWidth || !imgHeight || !viewportWidth || !viewportHeight) return;

      const scale = Math.max(
        viewportWidth / imgWidth,
        viewportHeight / imgHeight
      );
      const drawWidth = imgWidth * scale;
      const drawHeight = imgHeight * scale;
      const offsetX = (viewportWidth - drawWidth) * 0.5;
      const offsetY = (viewportHeight - drawHeight) * 0.42;

      ctx.drawImage(img, offsetX, offsetY, drawWidth, drawHeight);
    };

    const renderFrame = (desiredIndex) => {
      const clampedIndex = Math.max(0, Math.min(FRAME_COUNT - 1, desiredIndex));
      const usableIndex = findNearestLoadedIndex(clampedIndex);
      if (usableIndex === -1 || usableIndex === lastDrawnIndex) return;

      const img = frames[usableIndex];
      if (!img) return;

      drawCoverImage(img);
      lastDrawnIndex = usableIndex;
    };

    const resizeCanvas = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      viewportWidth = window.innerWidth;
      viewportHeight = window.innerHeight;

      canvas.width = Math.round(viewportWidth * dpr);
      canvas.height = Math.round(viewportHeight * dpr);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";

      lastDrawnIndex = -1;
      renderFrame(Math.round(currentProgress * (FRAME_COUNT - 1)));
    };

    const computeScrollProgress = () => {
      const maxScroll = heroStage.offsetHeight - viewportHeight;
      if (maxScroll <= 0) return 0;
      const scrolled = window.scrollY - heroStage.offsetTop;
      return Math.max(0, Math.min(1, scrolled / maxScroll));
    };

    const updateBackgroundVisibility = () => {
      if (!bgSequence) return;
      const fadeStart = heroStage.offsetHeight - viewportHeight * 0.25;
      const hidden = window.scrollY > fadeStart + viewportHeight * 0.75;
      bgSequence.style.opacity = hidden ? "0" : "1";
    };

    const tick = (timestamp) => {
      if (!lastTimestamp) lastTimestamp = timestamp;
      const dt = Math.min((timestamp - lastTimestamp) / 1000, 0.1);
      lastTimestamp = timestamp;

      if (prefersReducedMotion) {
        currentProgress = targetProgress;
      } else {
        const factor = 1 - Math.exp(-EASE_SPEED * dt);
        currentProgress += (targetProgress - currentProgress) * factor;
      }

      if (Math.abs(targetProgress - currentProgress) < 0.0001) {
        currentProgress = targetProgress;
      }

      const frameIndex = Math.round(currentProgress * (FRAME_COUNT - 1));
      renderFrame(frameIndex);

      if (currentProgress !== targetProgress) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = null;
        lastTimestamp = 0;
      }
    };

    const scheduleRender = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const loadFrame = (index) => {
      const img = new Image();
      img.decoding = "async";
      img.src = getFrameUrl(index);
      frames[index] = img;

      const markReady = () => {
        loaded[index] = true;
        const activeIndex = Math.round(currentProgress * (FRAME_COUNT - 1));
        if (
          lastDrawnIndex === -1 ||
          index === activeIndex ||
          Math.abs(index - activeIndex) < Math.abs(lastDrawnIndex - activeIndex)
        ) {
          lastDrawnIndex = -1;
          renderFrame(activeIndex);
        }
      };

      img.onload = () => {
        if (typeof img.decode === "function") {
          img.decode().then(markReady).catch(markReady);
        } else {
          markReady();
        }
      };
    };

    resizeCanvas();
    targetProgress = computeScrollProgress();
    currentProgress = targetProgress;
    updateBackgroundVisibility();

    loadFrame(0);
    for (let i = 1; i < FRAME_COUNT; i++) {
      loadFrame(i);
    }

    window.addEventListener(
      "scroll",
      () => {
        targetProgress = computeScrollProgress();
        updateBackgroundVisibility();
        scheduleRender();
      },
      { passive: true }
    );

    window.addEventListener("resize", () => {
      resizeCanvas();
      targetProgress = computeScrollProgress();
      updateBackgroundVisibility();
      scheduleRender();
    });
  }

  /* =========================================================
     2. Header State, Scroll Cue & Active Pill Navigation
     ========================================================= */
  const navPills = Array.from(document.querySelectorAll(".nav-pill"));
  const sections = navPills
    .map((pill) => document.getElementById(pill.dataset.section))
    .filter(Boolean);

  const setActiveNav = (sectionId) => {
    navPills.forEach((pill) => {
      pill.classList.toggle("is-active", pill.dataset.section === sectionId);
    });
  };

  const syncScrollChrome = () => {
    const y = window.scrollY;
    if (header && !document.body.classList.contains("projects-page")) {
      header.classList.toggle("is-scrolled", y > 24);
    }
    if (scrollCue) {
      scrollCue.style.opacity = y > 40 ? "0" : "1";
    }
    if (heroStage && y < heroStage.offsetHeight * 0.65) {
      setActiveNav("about");
    }
  };

  syncScrollChrome();
  window.addEventListener("scroll", syncScrollChrome, { passive: true });

  if ("IntersectionObserver" in window && sections.length) {
    const navObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setActiveNav(entry.target.id);
          }
        });
      },
      { rootMargin: "-35% 0px -50% 0px", threshold: 0 }
    );

    sections.forEach((section) => navObserver.observe(section));
  }

  /* =========================================================
     3. Reveal-on-Scroll Elements
     ========================================================= */
  const revealItems = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && !prefersReducedMotion) {
    const revealObserver = new IntersectionObserver(
      (entries, observer) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
    );

    revealItems.forEach((el) => revealObserver.observe(el));
  } else {
    revealItems.forEach((el) => el.classList.add("is-visible"));
  }

  /* =========================================================
     4. Project Quick-View Modal
     ========================================================= */
  const PROJECTS = {
    "cpp-algorithms": {
      tag: "C++ · Algorithms",
      title: "C++ Algorithm & Logic Suite",
      summary:
        "A clean C++17 codebase focused on sorting, searching, recursion, and graph algorithms with automated test cases and runtime benchmarking.",
      metrics: ["C++17 Standard", "42/42 Unit Checks", "O(n log n) Benchmarks"]
    },
    "python-automation": {
      tag: "Python · CLI Tools",
      title: "Python Data & Automation Toolkit",
      summary:
        "Modular Python scripts designed to parse structured records, automate repetitive file workflows, and practice clean algorithmic problem-solving.",
      metrics: ["Python 3.x", "Zero External Dependencies", "Automated Reporting"]
    },
    alexander: {
      tag: "Web Design",
      title: "Lawyer Alexander’s Landing Page",
      summary:
        "A high-trust legal landing experience pairing authoritative editorial typography, client case metrics, and a friction-free consultation booking flow.",
      metrics: ["+118% Consultation Bookings", "0.7s First Paint", "99 Lighthouse Performance"]
    },
    trava: {
      tag: "Web Development",
      title: "KeyPharma Company’s Trava Product Website",
      summary:
        "Responsive product storytelling and mobile-first discovery funnel engineered for KeyPharma’s Trava line to convert first-time visitors into buyers.",
      metrics: ["Mobile-First Architecture", "+64% Product Page Engagement", "Seamless Checkout Handoff"]
    },
    hebrew: {
      tag: "Web Development",
      title: "Hebrew Marketing Agency’s Website",
      summary:
        "Modern agency showcase featuring crisp service breakdowns, interactive case modules, and bilingual RTL/LTR layout precision.",
      metrics: ["3.2x Inbound Leads", "RTL & LTR Ready", "Custom Motion System"]
    },
    robert: {
      tag: "Web Design",
      title: "Robert’s Legal Landing Page",
      summary:
        "Conversion-focused legal lead generation site highlighting 10+ years of expertise, 98% win rate proof points, and instant case review CTAs.",
      metrics: ["98% Case Win Showcase", "+89% Qualified Leads", "24h Inquiry Funnel"]
    }
  };

  /* =========================================================
     4b. Projects Page Category Filter
     ========================================================= */
  const filterPills = Array.from(document.querySelectorAll(".filter-pill"));
  const filterCount = document.getElementById("filter-count");
  const archiveCards = Array.from(
    document.querySelectorAll("#projects-archive-grid .project-card")
  );

  if (filterPills.length && archiveCards.length) {
    filterPills.forEach((pill) => {
      pill.addEventListener("click", () => {
        const filter = pill.dataset.filter || "all";
        filterPills.forEach((p) => p.classList.toggle("is-active", p === pill));

        let visibleCount = 0;
        archiveCards.forEach((card) => {
          const matches = filter === "all" || card.dataset.category === filter;
          card.classList.toggle("is-hidden", !matches);
          if (matches) {
            card.classList.add("is-visible");
            visibleCount++;
          }
        });

        if (filterCount) {
          filterCount.textContent = `Showing ${visibleCount} ${
            visibleCount === 1 ? "project" : "projects"
          }`;
        }
      });
    });
  }

  const modal = document.getElementById("project-modal");
  const modalTag = document.getElementById("modal-tag");
  const modalTitle = document.getElementById("modal-title");
  const modalSummary = document.getElementById("modal-summary");
  const modalMetrics = document.getElementById("modal-metrics");

  const openProjectModal = (key) => {
    const data = PROJECTS[key];
    if (!data || !modal) return;

    modalTag.textContent = data.tag;
    modalTitle.textContent = data.title;
    modalSummary.textContent = data.summary;
    modalMetrics.innerHTML = data.metrics.map((m) => `<span>${m}</span>`).join("");
    modal.hidden = false;
    document.body.style.overflow = "hidden";
  };

  const closeProjectModal = () => {
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    document.body.style.overflow = "";
  };

  document.querySelectorAll(".project-card").forEach((card) => {
    card.addEventListener("click", () => openProjectModal(card.dataset.project));
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openProjectModal(card.dataset.project);
      }
    });
  });

  document.querySelectorAll("[data-close-modal]").forEach((el) => {
    el.addEventListener("click", closeProjectModal);
  });

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeProjectModal();
  });

  /* =========================================================
     5. Contact Form & Year
     ========================================================= */
  const yearEl = document.getElementById("year");
  if (yearEl) {
    yearEl.textContent = String(new Date().getFullYear());
  }

  const form = document.getElementById("project-form");
  const formStatus = document.getElementById("form-status");
  if (form && formStatus) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const name = new FormData(form).get("name") || "there";
      formStatus.textContent = `Thanks, ${name}! Your project inquiry is ready — expect a response within 24 hours.`;
      form.reset();
    });
  }
})();
