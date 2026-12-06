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
  const saveData = Boolean(
    navigator.connection && navigator.connection.saveData
  );
  const isMobileViewport = () => window.innerWidth <= 860;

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
    let isBgHidden = false;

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
      const mobile = isMobileViewport();
      const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2);
      viewportWidth = window.innerWidth;
      viewportHeight = window.innerHeight;

      canvas.width = Math.round(viewportWidth * dpr);
      canvas.height = Math.round(viewportHeight * dpr);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = mobile ? "medium" : "high";

      lastDrawnIndex = -1;
      renderFrame(Math.round(currentProgress * (FRAME_COUNT - 1)));
    };

    const computeScrollProgress = () => {
      const maxScroll = heroStage.offsetHeight - window.innerHeight;
      if (maxScroll <= 0) return 0;
      const scrolled = window.scrollY - heroStage.offsetTop;
      return Math.max(0, Math.min(1, scrolled / maxScroll));
    };

    const updateBackgroundVisibility = () => {
      if (!bgSequence) return;
      const fadeStart = heroStage.offsetHeight - window.innerHeight * 0.25;
      isBgHidden = window.scrollY > fadeStart + window.innerHeight * 0.75;
      bgSequence.style.opacity = isBgHidden ? "0" : "1";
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

      if (!isBgHidden) {
        const frameIndex = Math.round(currentProgress * (FRAME_COUNT - 1));
        renderFrame(frameIndex);
      }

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

    const loadFrame = (index) =>
      new Promise((resolve) => {
        const img = new Image();
        img.decoding = "async";
        frames[index] = img;

        const markReady = () => {
          loaded[index] = true;
          const activeIndex = Math.round(currentProgress * (FRAME_COUNT - 1));
          if (
            !isBgHidden &&
            (lastDrawnIndex === -1 ||
              index === activeIndex ||
              Math.abs(index - activeIndex) <
                Math.abs(lastDrawnIndex - activeIndex))
          ) {
            lastDrawnIndex = -1;
            renderFrame(activeIndex);
          }
          resolve();
        };

        img.onload = () => {
          if (typeof img.decode === "function") {
            img.decode().then(markReady).catch(markReady);
          } else {
            markReady();
          }
        };

        img.onerror = () => resolve();
        img.src = getFrameUrl(index);
      });

    // Build a keyframe-first load order so scrubbing feels responsive immediately
    const buildProgressiveOrder = (strideLimit = 1) => {
      const order = [];
      const seen = new Set([0]);
      for (const step of [8, 4, 2, 1]) {
        if (step < strideLimit) continue;
        for (let i = step; i < FRAME_COUNT; i += step) {
          if (!seen.has(i)) {
            seen.add(i);
            order.push(i);
          }
        }
      }
      return order;
    };

    const startProgressiveLoading = () => {
      if (prefersReducedMotion) return;

      const strideLimit = saveData ? 4 : 1;
      const queue = buildProgressiveOrder(strideLimit);
      const concurrency = isMobileViewport() ? 4 : 8;
      let cursor = 0;

      const runNext = () => {
        if (cursor >= queue.length) return;
        const index = queue[cursor++];
        loadFrame(index).then(runNext);
      };

      for (let i = 0; i < Math.min(concurrency, queue.length); i++) {
        runNext();
      }
    };

    resizeCanvas();
    targetProgress = computeScrollProgress();
    currentProgress = targetProgress;
    updateBackgroundVisibility();

    loadFrame(0).then(startProgressiveLoading);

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
      const nextWidth = window.innerWidth;
      const nextHeight = window.innerHeight;
      // Ignore small height-only shifts caused by mobile URL bar collapse/expand
      if (
        nextWidth !== viewportWidth ||
        Math.abs(nextHeight - viewportHeight) > 120
      ) {
        resizeCanvas();
      }
      targetProgress = computeScrollProgress();
      updateBackgroundVisibility();
      scheduleRender();
    });
  }

  /* =========================================================
     2. Header State, Scroll Cue, Active Nav & Mobile Drawer
     ========================================================= */
  const navPills = Array.from(document.querySelectorAll(".nav-pill"));
  const mobileNavLinks = Array.from(
    document.querySelectorAll(".mobile-nav-link[data-section]")
  );
  const sections = navPills
    .map((pill) => document.getElementById(pill.dataset.section))
    .filter(Boolean);

  const mobileMenuBtn = document.getElementById("mobile-menu-btn");
  const mobileDrawer = document.getElementById("mobile-nav-drawer");
  const modal = document.getElementById("project-modal");
  const uploadModal = document.getElementById("upload-project-modal");
  const ownerAuthModal = document.getElementById("owner-auth-modal");
  let drawerCloseTimer = null;

  const syncBodyScrollLock = () => {
    const drawerOpen = Boolean(
      mobileDrawer &&
        !mobileDrawer.hidden &&
        mobileDrawer.getAttribute("aria-hidden") === "false"
    );
    const modalOpen = Boolean(modal && !modal.hidden);
    const uploadOpen = Boolean(uploadModal && !uploadModal.hidden);
    const ownerAuthOpen = Boolean(ownerAuthModal && !ownerAuthModal.hidden);
    document.body.style.overflow =
      drawerOpen || modalOpen || uploadOpen || ownerAuthOpen ? "hidden" : "";
  };

  const openMobileDrawer = () => {
    if (!mobileDrawer || !mobileMenuBtn) return;
    if (drawerCloseTimer) {
      window.clearTimeout(drawerCloseTimer);
      drawerCloseTimer = null;
    }
    mobileDrawer.hidden = false;
    mobileDrawer.style.pointerEvents = "";
    mobileDrawer.setAttribute("aria-hidden", "false");
    mobileMenuBtn.setAttribute("aria-expanded", "true");
    mobileMenuBtn.setAttribute("aria-label", "Close navigation menu");
    syncBodyScrollLock();

    window.requestAnimationFrame(() => {
      mobileDrawer.classList.add("is-open");
    });

    const firstLink = mobileDrawer.querySelector(".mobile-nav-link");
    if (firstLink) firstLink.focus();
  };

  const closeMobileDrawer = (restoreFocus = false) => {
    if (!mobileDrawer || !mobileMenuBtn || mobileDrawer.hidden) return;
    mobileDrawer.classList.remove("is-open");
    mobileDrawer.style.pointerEvents = "none";
    mobileDrawer.setAttribute("aria-hidden", "true");
    mobileMenuBtn.setAttribute("aria-expanded", "false");
    mobileMenuBtn.setAttribute("aria-label", "Open navigation menu");
    syncBodyScrollLock();

    drawerCloseTimer = window.setTimeout(() => {
      mobileDrawer.hidden = true;
      mobileDrawer.style.pointerEvents = "";
      drawerCloseTimer = null;
    }, 280);

    if (restoreFocus) {
      mobileMenuBtn.focus();
    }
  };

  if (mobileMenuBtn && mobileDrawer) {
    mobileMenuBtn.addEventListener("click", () => {
      if (mobileDrawer.hidden) {
        openMobileDrawer();
      } else {
        closeMobileDrawer(true);
      }
    });

    mobileDrawer.querySelectorAll("[data-close-drawer]").forEach((el) => {
      el.addEventListener("click", () => closeMobileDrawer(false));
    });

    window.addEventListener("resize", () => {
      if (!isMobileViewport() && !mobileDrawer.hidden) {
        closeMobileDrawer(false);
      }
    });
  }

  const setActiveNav = (sectionId) => {
    navPills.forEach((pill) => {
      pill.classList.toggle("is-active", pill.dataset.section === sectionId);
    });
    mobileNavLinks.forEach((link) => {
      link.classList.toggle("is-active", link.dataset.section === sectionId);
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
  const archiveGrid = document.getElementById("projects-archive-grid");

  const getActiveFilter = () => {
    const active = filterPills.find((p) => p.classList.contains("is-active"));
    return active ? active.dataset.filter || "all" : "all";
  };

  const applyArchiveFilter = (filter = getActiveFilter()) => {
    if (!archiveGrid) return;
    const cards = Array.from(archiveGrid.querySelectorAll(".project-card"));
    let visibleCount = 0;

    cards.forEach((card) => {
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
  };

  if (filterPills.length && archiveGrid) {
    filterPills.forEach((pill) => {
      pill.addEventListener("click", () => {
        const filter = pill.dataset.filter || "all";
        filterPills.forEach((p) => p.classList.toggle("is-active", p === pill));
        applyArchiveFilter(filter);
      });
    });
  }

  /* =========================================================
     4c. Public Project Loading & Owner-Only GitHub Publishing
     ========================================================= */
  const GITHUB_OWNER = "Shajee-Design";
  const GITHUB_REPO = "shajee.studioz";
  const GITHUB_BRANCH = "main";
  const PROJECTS_FILE_PATH = "projects.json";
  const OWNER_TOKEN_STORAGE_KEY = "shajee_owner_token_v1";

  const CATEGORY_LABELS = {
    cpp: "C++",
    python: "Python",
    "web-design": "Web Design",
    "web-dev": "Web Development"
  };

  const uploadedGrid = document.getElementById("uploaded-projects-grid");
  const uploadForm = document.getElementById("upload-project-form");
  const uploadTitleInput = document.getElementById("upload-title");
  const uploadCategoryInput = document.getElementById("upload-category");
  const uploadGithubInput = document.getElementById("upload-github");
  const uploadDescriptionInput = document.getElementById("upload-description");
  const uploadFileInput = document.getElementById("upload-file-input");
  const uploadDropzone = document.getElementById("upload-dropzone");
  const uploadFileLabel = document.getElementById("upload-file-label");
  const uploadFileMeta = document.getElementById("upload-file-meta");
  const uploadError = document.getElementById("upload-error");

  const ownerAuthForm = document.getElementById("owner-auth-form");
  const ownerTokenInput = document.getElementById("owner-token-input");
  const ownerAuthError = document.getElementById("owner-auth-error");
  const ownerAuthSubmit = document.getElementById("owner-auth-submit");

  let lastUploadTrigger = null;
  let lastOwnerAuthTrigger = null;
  let pendingFile = null;
  let uploadedProjects = [];
  let ownerToken = "";
  let isOwnerMode = false;
  let toastTimer = null;

  const showToast = (message) => {
    let toast = document.getElementById("site-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "site-toast";
      toast.className = "site-toast";
      toast.setAttribute("role", "status");
      toast.setAttribute("aria-live", "polite");
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.hidden = false;
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.hidden = true;
    }, 5000);
  };

  const encodeBase64Utf8 = (str) =>
    window.btoa(unescape(encodeURIComponent(str)));

  const decodeBase64Utf8 = (b64) =>
    decodeURIComponent(escape(window.atob(String(b64 || "").replace(/\s+/g, ""))));

  const escapeHtml = (value) =>
    String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const formatFileSize = (bytes) => {
    if (!Number.isFinite(bytes) || bytes < 1024) return `${bytes || 0} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const normalizeGitHubUrl = (raw) => {
    const trimmed = String(raw || "").trim();
    if (!trimmed) return null;
    const withScheme = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    try {
      const parsed = new URL(withScheme);
      const host = parsed.hostname.toLowerCase();
      if (
        (host === "github.com" || host === "www.github.com") &&
        parsed.pathname.length > 1
      ) {
        return parsed.toString();
      }
      return null;
    } catch {
      return null;
    }
  };

  const verifyGitHubToken = async (token) => {
    const clean = String(token || "").trim();
    if (!clean) {
      return { ok: false, message: "Please enter your GitHub Personal Access Token." };
    }
    try {
      const res = await fetch(
        `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}`,
        {
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${clean}`
          },
          cache: "no-store"
        }
      );
      if (res.status === 401) {
        return { ok: false, message: "Invalid or expired GitHub token." };
      }
      if (!res.ok) {
        return {
          ok: false,
          message: `Could not verify repository access (HTTP ${res.status}).`
        };
      }
      const repoData = await res.json();
      if (!repoData.permissions || !repoData.permissions.push) {
        return {
          ok: false,
          message: "This token does not have write (Contents) permission on shajee.studioz."
        };
      }
      return { ok: true };
    } catch {
      return {
        ok: false,
        message: "Network error while verifying token with GitHub."
      };
    }
  };

  const fetchGitHubProjectsFile = async (token) => {
    const headers = {
      Accept: "application/vnd.github+json"
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(
      `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${PROJECTS_FILE_PATH}?ref=${GITHUB_BRANCH}&t=${Date.now()}`,
      { headers, cache: "no-store" }
    );
    if (res.status === 404) {
      return { sha: null, items: [] };
    }
    if (!res.ok) {
      throw new Error(`GitHub API error (${res.status})`);
    }
    const data = await res.json();
    const rawText = decodeBase64Utf8(data.content || "");
    const parsed = rawText.trim() ? JSON.parse(rawText) : [];
    return {
      sha: data.sha || null,
      items: Array.isArray(parsed) ? parsed : []
    };
  };

  const commitProjectsToGitHub = async (updaterFn, commitMessage) => {
    if (!isOwnerMode || !ownerToken) {
      throw new Error("Owner authentication required.");
    }
    const { sha, items } = await fetchGitHubProjectsFile(ownerToken);
    const nextItems = updaterFn(items);
    const body = {
      message: commitMessage,
      content: encodeBase64Utf8(`${JSON.stringify(nextItems, null, 2)}\n`),
      branch: GITHUB_BRANCH
    };
    if (sha) {
      body.sha = sha;
    }

    const putRes = await fetch(
      `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${PROJECTS_FILE_PATH}`,
      {
        method: "PUT",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${ownerToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(body)
      }
    );

    if (!putRes.ok) {
      const errJson = await putRes.json().catch(() => ({}));
      if (
        putRes.status === 403 &&
        /resource not accessible/i.test(errJson.message || "")
      ) {
        throw new Error(
          "This token lacks write access to shajee.studioz. Click 'Switch Token' and use a Classic token (ghp_...) with the 'repo' scope checked."
        );
      }
      throw new Error(
        errJson.message || `Failed to publish to GitHub (HTTP ${putRes.status}).`
      );
    }

    uploadedProjects = nextItems;
    renderUploadedProjects();
  };

  const loadPublicProjects = async () => {
    try {
      if (isOwnerMode && ownerToken) {
        const { items } = await fetchGitHubProjectsFile(ownerToken);
        uploadedProjects = items;
        renderUploadedProjects();
        return;
      }
    } catch {
      // Fall back to static projects.json
    }

    try {
      const res = await fetch(`./${PROJECTS_FILE_PATH}?t=${Date.now()}`, {
        cache: "no-store"
      });
      if (!res.ok) return;
      const parsed = await res.json();
      uploadedProjects = Array.isArray(parsed) ? parsed : [];
      renderUploadedProjects();
    } catch {
      // Keep current list on offline/file:// preview
    }
  };

  const readFilePreview = (file) =>
    new Promise((resolve) => {
      if (!file) {
        resolve({ previewType: "file", previewData: "" });
        return;
      }

      if (file.type.startsWith("image/") && file.size <= 350 * 1024) {
        const reader = new FileReader();
        reader.onload = () =>
          resolve({
            previewType: "image",
            previewData: typeof reader.result === "string" ? reader.result : ""
          });
        reader.onerror = () => resolve({ previewType: "file", previewData: "" });
        reader.readAsDataURL(file);
        return;
      }

      const codeExtPattern = /\.(cpp|cc|c|h|hpp|py|js|ts|jsx|tsx|html|css|java|json|md|txt)$/i;
      if (codeExtPattern.test(file.name) && file.size <= 512 * 1024) {
        file
          .text()
          .then((text) => {
            const snippet = text
              .split(/\r?\n/)
              .slice(0, 6)
              .join("\n")
              .slice(0, 360);
            resolve({ previewType: "code", previewData: snippet });
          })
          .catch(() => resolve({ previewType: "file", previewData: "" }));
        return;
      }

      resolve({ previewType: "file", previewData: "" });
    });

  const buildPreviewMarkup = (project) => {
    const extMatch = String(project.fileName || "").match(/\.([a-z0-9]+)$/i);
    const ext = extMatch ? extMatch[1].toUpperCase() : "FILE";

    if (project.previewType === "image" && project.previewData) {
      return `<img class="uploaded-image-preview" src="${escapeHtml(
        project.previewData
      )}" alt="${escapeHtml(project.title)} preview" />`;
    }

    if (project.previewType === "code" && project.previewData) {
      return `
        <span class="preview-watermark preview-watermark--code">${escapeHtml(ext)}</span>
        <div class="mockup-terminal">
          <div class="terminal-bar">
            <span class="terminal-dots"><i></i><i></i><i></i></span>
            <span>${escapeHtml(project.fileName)}</span>
          </div>
          <pre class="terminal-code"><code>${escapeHtml(project.previewData)}</code></pre>
          <div class="terminal-foot">
            <span>${escapeHtml(project.fileSize)}</span>
            <span>GitHub Repo &nearr;</span>
          </div>
        </div>
      `;
    }

    return `
      <span class="preview-watermark preview-watermark--code">${escapeHtml(ext)}</span>
      <div class="mockup-file-card">
        <div class="mockup-file-head">
          <span class="mockup-file-ext">${escapeHtml(ext)}</span>
          <span class="mockup-file-size">${escapeHtml(project.fileSize)}</span>
        </div>
        <div class="mockup-file-name">${escapeHtml(project.fileName)}</div>
        <span class="mockup-file-cta">Open GitHub Repository &nearr;</span>
      </div>
    `;
  };

  const createUploadedCard = (project) => {
    const article = document.createElement("article");
    article.className = "project-card uploaded-project-card is-visible";
    article.dataset.category = project.category || "cpp";
    article.dataset.uploadedId = project.id;

    const previewTone =
      project.category === "python"
        ? "project-preview--code-py"
        : project.category === "cpp"
        ? "project-preview--code-cpp"
        : "project-preview--uploaded";

    const categoryLabel =
      CATEGORY_LABELS[project.category] || project.category || "Project";

    const removeButtonMarkup = isOwnerMode
      ? `<button type="button" class="uploaded-card-remove" data-remove-project="${escapeHtml(
          project.id
        )}" aria-label="Remove ${escapeHtml(project.title)}">&times;</button>`
      : "";

    article.innerHTML = `
      ${removeButtonMarkup}
      <a class="uploaded-card-link" href="${escapeHtml(
        project.githubUrl
      )}" target="_blank" rel="noopener noreferrer">
        <div class="project-preview ${previewTone}">
          ${buildPreviewMarkup(project)}
        </div>
        <div class="project-meta">
          <h3>${escapeHtml(project.title)}</h3>
          <p>${escapeHtml(project.description)}</p>
          <div class="project-tags">
            <span class="tag-pill">${escapeHtml(categoryLabel)}</span>
            <span class="github-pill">
              <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.65 7.65 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/>
              </svg>
              <span>View on GitHub &nearr;</span>
            </span>
          </div>
        </div>
      </a>
    `;

    return article;
  };

  const renderUploadedProjects = () => {
    const items = uploadedProjects;

    if (uploadedGrid) {
      uploadedGrid.innerHTML = "";
      items.forEach((project) => {
        uploadedGrid.appendChild(createUploadedCard(project));
      });
      uploadedGrid.hidden = items.length === 0;
    }

    if (archiveGrid) {
      archiveGrid
        .querySelectorAll(".uploaded-project-card")
        .forEach((el) => el.remove());

      for (let i = items.length - 1; i >= 0; i--) {
        archiveGrid.prepend(createUploadedCard(items[i]));
      }
      applyArchiveFilter();
    }
  };

  const syncOwnerUI = () => {
    document.querySelectorAll("[data-open-upload]").forEach((btn) => {
      btn.hidden = !isOwnerMode;
    });
    document.querySelectorAll("[data-switch-token]").forEach((btn) => {
    btn.addEventListener("click", () => {
      closeUploadModal();
      openOwnerAuthModal(btn);
    });
  });

  document.querySelectorAll("[data-owner-logout]").forEach((btn) => {
      btn.hidden = !isOwnerMode;
    });
    document.querySelectorAll("[data-open-owner-auth]").forEach((btn) => {
      btn.textContent = isOwnerMode ? "Owner Unlocked" : "Owner";
    });
    renderUploadedProjects();
  };

  const removeUploadedProject = async (id) => {
    if (!isOwnerMode || !ownerToken) return;
    const target = uploadedProjects.find((item) => item.id === id);
    try {
      await commitProjectsToGitHub(
        (items) => items.filter((item) => item.id !== id),
        `Remove project: ${target ? target.title : id}`
      );
      showToast("Project removed from repository. Live site updates in ~30s.");
    } catch (err) {
      showToast(err.message || "Could not remove project from GitHub.");
    }
  };

  document.addEventListener("click", (event) => {
    const removeBtn = event.target.closest("[data-remove-project]");
    if (!removeBtn) return;
    event.preventDefault();
    event.stopPropagation();
    removeUploadedProject(removeBtn.dataset.removeProject);
  });

  const updateSelectedFileUI = (file) => {
    pendingFile = file || null;
    if (!uploadDropzone || !uploadFileLabel || !uploadFileMeta) return;

    if (file) {
      uploadDropzone.classList.add("has-file");
      uploadFileLabel.textContent = file.name;
      uploadFileMeta.textContent = `Ready (${formatFileSize(file.size)})`;
    } else {
      uploadDropzone.classList.remove("has-file");
      uploadFileLabel.textContent = "Choose a project file or drag & drop";
      uploadFileMeta.textContent =
        "Supports .cpp, .py, .html, .js, .zip, .pdf, screenshots & more";
    }
  };

  const openOwnerAuthModal = (triggerEl = null) => {
    if (!ownerAuthModal) return;
    lastOwnerAuthTrigger = triggerEl || document.activeElement;
    if (ownerAuthError) ownerAuthError.textContent = "";
    ownerAuthModal.hidden = false;
    syncBodyScrollLock();
    if (ownerTokenInput) ownerTokenInput.focus();
  };

  const closeOwnerAuthModal = () => {
    if (!ownerAuthModal || ownerAuthModal.hidden) return;
    ownerAuthModal.hidden = true;
    syncBodyScrollLock();
    if (
      lastOwnerAuthTrigger &&
      typeof lastOwnerAuthTrigger.focus === "function"
    ) {
      lastOwnerAuthTrigger.focus();
      lastOwnerAuthTrigger = null;
    }
  };

  const openUploadModal = (triggerEl = null) => {
    if (!isOwnerMode) {
      openOwnerAuthModal(triggerEl);
      return;
    }
    if (!uploadModal) return;
    lastUploadTrigger = triggerEl || document.activeElement;
    if (uploadError) uploadError.textContent = "";
    uploadModal.hidden = false;
    syncBodyScrollLock();
    if (uploadTitleInput) uploadTitleInput.focus();
  };

  const closeUploadModal = () => {
    if (!uploadModal || uploadModal.hidden) return;
    uploadModal.hidden = true;
    syncBodyScrollLock();
    if (lastUploadTrigger && typeof lastUploadTrigger.focus === "function") {
      lastUploadTrigger.focus();
      lastUploadTrigger = null;
    }
  };

  document.querySelectorAll("[data-open-upload]").forEach((btn) => {
    btn.addEventListener("click", () => openUploadModal(btn));
  });

  document.querySelectorAll("[data-close-upload]").forEach((el) => {
    el.addEventListener("click", closeUploadModal);
  });

  document.querySelectorAll("[data-open-owner-auth]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (isOwnerMode) {
        openUploadModal(btn);
      } else {
        openOwnerAuthModal(btn);
      }
    });
  });

  document.querySelectorAll("[data-close-owner-auth]").forEach((el) => {
    el.addEventListener("click", closeOwnerAuthModal);
  });

  document.querySelectorAll("[data-switch-token]").forEach((btn) => {
    btn.addEventListener("click", () => {
      closeUploadModal();
      openOwnerAuthModal(btn);
    });
  });

  document.querySelectorAll("[data-owner-logout]").forEach((btn) => {
    btn.addEventListener("click", () => {
      ownerToken = "";
      isOwnerMode = false;
      try {
        window.localStorage.removeItem(OWNER_TOKEN_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      closeUploadModal();
      syncOwnerUI();
      showToast("Owner Mode locked.");
    });
  });

  if (ownerAuthForm) {
    ownerAuthForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (ownerAuthError) ownerAuthError.textContent = "";
      const token = String(ownerTokenInput?.value || "").trim();

      if (ownerAuthSubmit) ownerAuthSubmit.disabled = true;
      const result = await verifyGitHubToken(token);
      if (ownerAuthSubmit) ownerAuthSubmit.disabled = false;

      if (!result.ok) {
        if (ownerAuthError) ownerAuthError.textContent = result.message;
        return;
      }

      ownerToken = token;
      isOwnerMode = true;
      try {
        window.localStorage.setItem(OWNER_TOKEN_STORAGE_KEY, token);
      } catch {
        // Ignore storage errors
      }
      ownerAuthForm.reset();
      closeOwnerAuthModal();
      syncOwnerUI();
      await loadPublicProjects();
      showToast("Owner Mode unlocked! You can now upload or remove projects.");
    });
  }

  if (uploadFileInput) {
    uploadFileInput.addEventListener("change", () => {
      updateSelectedFileUI(uploadFileInput.files && uploadFileInput.files[0]);
    });
  }

  if (uploadDropzone) {
    uploadDropzone.addEventListener("dragover", (event) => {
      event.preventDefault();
      uploadDropzone.classList.add("is-dragover");
    });

    uploadDropzone.addEventListener("dragleave", () => {
      uploadDropzone.classList.remove("is-dragover");
    });

    uploadDropzone.addEventListener("drop", (event) => {
      event.preventDefault();
      uploadDropzone.classList.remove("is-dragover");
      const file =
        event.dataTransfer &&
        event.dataTransfer.files &&
        event.dataTransfer.files[0];
      if (!file) return;
      if (uploadFileInput && typeof DataTransfer !== "undefined") {
        try {
          const dt = new DataTransfer();
          dt.items.add(file);
          uploadFileInput.files = dt.files;
        } catch {
          // Fallback uses pendingFile directly
        }
      }
      updateSelectedFileUI(file);
    });
  }

  if (uploadForm) {
    uploadForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (uploadError) uploadError.textContent = "";

      if (!isOwnerMode || !ownerToken) {
        closeUploadModal();
        openOwnerAuthModal();
        return;
      }

      const title = String(uploadTitleInput?.value || "").trim();
      const category = String(uploadCategoryInput?.value || "cpp");
      const description = String(uploadDescriptionInput?.value || "").trim();
      const normalizedGithub = normalizeGitHubUrl(uploadGithubInput?.value);
      const file =
        pendingFile ||
        (uploadFileInput && uploadFileInput.files && uploadFileInput.files[0]);

      if (!title || !description) {
        if (uploadError) {
          uploadError.textContent = "Please fill in the project title and description.";
        }
        return;
      }

      if (!normalizedGithub) {
        if (uploadError) {
          uploadError.textContent =
            "Please enter a valid GitHub repository URL (e.g. https://github.com/username/repo).";
        }
        return;
      }

      if (!file) {
        if (uploadError) {
          uploadError.textContent = "Please choose a project file to upload.";
        }
        return;
      }

      const submitBtn = uploadForm.querySelector('button[type="submit"]');
      const submitLabel = submitBtn ? submitBtn.querySelector("span") : null;
      if (submitBtn) submitBtn.disabled = true;
      if (submitLabel) submitLabel.textContent = "Publishing...";

      try {
        const preview = await readFilePreview(file);
        const newProject = {
          id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          title,
          category,
          description,
          githubUrl: normalizedGithub,
          fileName: file.name,
          fileSize: formatFileSize(file.size),
          previewType: preview.previewType,
          previewData: preview.previewData
        };

        await commitProjectsToGitHub(
          (existing) => [newProject, ...existing],
          `Add project: ${title}`
        );

        uploadForm.reset();
        updateSelectedFileUI(null);
        closeUploadModal();
        showToast("Project published! All viewers will see it live in ~30 seconds.");
      } catch (err) {
        if (uploadError) {
          uploadError.textContent =
            err.message || "Failed to publish project to GitHub.";
        }
      } finally {
        if (submitBtn) submitBtn.disabled = false;
        if (submitLabel) submitLabel.textContent = "Publish Project";
      }
    });
  }

  const initProjectsAndOwnerState = async () => {
    syncOwnerUI();
    await loadPublicProjects();

    try {
      const savedToken = window.localStorage.getItem(OWNER_TOKEN_STORAGE_KEY);
      if (savedToken) {
        const check = await verifyGitHubToken(savedToken);
        if (check.ok) {
          ownerToken = savedToken;
          isOwnerMode = true;
          syncOwnerUI();
          await loadPublicProjects();
        } else {
          window.localStorage.removeItem(OWNER_TOKEN_STORAGE_KEY);
        }
      }
    } catch {
      // Ignore storage/network errors
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get("owner") === "1" && !isOwnerMode) {
      openOwnerAuthModal();
    }
  };

  initProjectsAndOwnerState();

  const modalTag = document.getElementById("modal-tag");
  const modalTitle = document.getElementById("modal-title");
  const modalSummary = document.getElementById("modal-summary");
  const modalMetrics = document.getElementById("modal-metrics");
  let lastModalTrigger = null;

  const openProjectModal = (key, triggerEl = null) => {
    const data = PROJECTS[key];
    if (!data || !modal) return;

    lastModalTrigger = triggerEl || document.activeElement;
    modalTag.textContent = data.tag;
    modalTitle.textContent = data.title;
    modalSummary.textContent = data.summary;
    modalMetrics.innerHTML = data.metrics.map((m) => `<span>${m}</span>`).join("");
    modal.hidden = false;
    syncBodyScrollLock();

    const closeBtn = modal.querySelector(".modal-close");
    if (closeBtn) closeBtn.focus();
  };

  const closeProjectModal = () => {
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    syncBodyScrollLock();
    if (lastModalTrigger && typeof lastModalTrigger.focus === "function") {
      lastModalTrigger.focus();
      lastModalTrigger = null;
    }
  };

  document.querySelectorAll(".project-card").forEach((card) => {
    card.addEventListener("click", () =>
      openProjectModal(card.dataset.project, card)
    );
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openProjectModal(card.dataset.project, card);
      }
    });
  });

  document.querySelectorAll("[data-close-modal]").forEach((el) => {
    el.addEventListener("click", closeProjectModal);
  });

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeProjectModal();
      closeUploadModal();
      closeOwnerAuthModal();
      closeMobileDrawer(true);
    }
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "o") {
      event.preventDefault();
      if (isOwnerMode) {
        openUploadModal();
      } else {
        openOwnerAuthModal();
      }
    }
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
