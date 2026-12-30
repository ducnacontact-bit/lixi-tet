const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const APP_BASE =
  window.location.pathname === "/lixi-tet" ||
  window.location.pathname.startsWith("/lixi-tet/")
    ? "/lixi-tet"
    : "";
const appPath = (path) => `${APP_BASE}${path}`;

let fortunes = [];
let loggedIn = false;
let soundOn = musicEnabled;
let latestResult = "";
let rewardShare = null;
let pendingEnvelopeReveal = null;
let activeReward = null;
let rewardPeelFinished = false;
let currentUserId = null;
let rewardBusy = false;
let envelopeBusy = false;
let rewardStateChecked = false;
let rewardRecovery = null;
let rewardCatalog = [];
let rewardCatalogReady = false;
let paperPeelCleanup = null;
let bankCatalog = [];
let bankCatalogRequest;
function loadBankSuggestions() {
  bankCatalogRequest ??= api('/api/banks').then(rows => { bankCatalog = rows; }).catch(() => { bankCatalogRequest = null; });
  return bankCatalogRequest;
}
let shareOrigin = "";
let recipient = "";
let selectedEnvelope = "LOC";
let historyIndex = 0;
let historyTimer;
let toastTimer;

const envelopeMeta = {
  LOC: { label: "LỘC", desc: "Khai mở tài lộc và cơ hội mới" },
  AN: { label: "AN", desc: "Bình an trọn vẹn và tâm sáng" },
  PHUC: { label: "PHÚC", desc: "Sum vầy ấm áp và gắn kết" },
  DUC: { label: "ĐỨC", desc: "Dấu ấn riêng gửi chủ nhà" },
};

const audioManager = (() => {
  const bgm = springMusic;
  let blocked = false;
  bgm.addEventListener('playing', () => {
    blocked = false;
    updateSoundButton();
  });
  const files = {
    shake: new Audio(appPath("/audio/shake.wav")),
    lixi: new Audio(appPath("/audio/lixi-open.wav")),
  };
  Object.values(files).forEach((audio) => {
    audio.preload = 'none';
    audio.volume = 0.65;
  });
  return {
    get blocked() { return blocked; },
    playBgm() {
      if (soundOn && bgm.paused) bgm.play().then(() => {
        if (!soundOn) bgm.pause();
      }).catch(error => {
        if (soundOn && bgm.paused && error.name === 'NotAllowedError') {
          blocked = true;
          updateSoundButton();
        }
      });
    },
    pauseBgm() {
      blocked = false;
      bgm.pause();
    },
    playSfx(type, loop = false) {
      if (!soundOn || !files[type]) return;
      this.playBgm();
      files[type].loop = loop;
      files[type].currentTime = 0;
      files[type].play().catch(() => {});
    },
    stopSfx(type) {
      if (!files[type]) return;
      files[type].pause();
      files[type].loop = false;
      files[type].currentTime = 0;
    },
    stopAllSfx() {
      Object.keys(files).forEach(type => this.stopSfx(type));
    },
  };
})();

function escapeHTML(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ],
  );
}

async function api(url, options = {}) {
  const response = await fetch(/^https?:\/\//.test(url) ? url : appPath(url), {
    credentials: "same-origin",
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    if (response.status === 413) throw Error('Ảnh QR chưa được tối ưu để gửi. Hãy chọn lại ảnh tối đa 5 MB hoặc dùng Nhập STK.');
    if (response.status === 404) throw Error('Máy chủ chưa cập nhật tính năng này. Vui lòng thử lại sau.');
    throw Error('Máy chủ chưa trả được kết quả (HTTP ' + response.status + '). Vui lòng thử lại.');
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || "Có lỗi xảy ra");
  return data;
}

function money(value) {
  return `${new Intl.NumberFormat("vi-VN").format(Number(value))}đ`;
}

function toast(message) {
  const node = $("#toast");
  if (!node) return;
  // Native dialogs occupy the top layer, above toasts attached to the body.
  const owner = document.querySelector('dialog[open]') || document.body;
  if (node.parentElement !== owner) owner.append(node);
  node.textContent = String(message || "Có lỗi xảy ra");
  node.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove("show"), 3000);
}

function updateSoundButton() {
  const button = $("#soundToggle");
  if (button && soundOn && audioManager.blocked) {
    button.textContent = "♪";
    button.classList.remove("is-on");
    button.setAttribute("aria-pressed", "false");
    button.title = "Chạm để phát nhạc";
    button.setAttribute("aria-label", button.title);
    return;
  }
  if (!button) return;
  button.textContent = soundOn ? "♫" : "♪";
  button.classList.toggle("is-on", soundOn);
  button.setAttribute("aria-pressed", String(soundOn));
  button.setAttribute("aria-label", soundOn ? "Tắt âm thanh" : "Bật âm thanh");
  button.title = soundOn ? 'Tắt nhạc và hiệu ứng' : 'Bật nhạc và hiệu ứng';
}

function mountAuth() {
  if ($("#authModal")) return;
  document.body.insertAdjacentHTML(
    "beforeend",
    `<div class="modal-backdrop" id="authModal"><div class="result-modal auth-modal"><button class="modal-close" id="closeAuth" type="button" aria-label="Đóng">×</button><div class="modal-flower">✿</div><p class="eyebrow">MỞ LỘC RIÊNG DÀNH CHO BẠN</p><h3 class="modal-title">Đăng nhập để nhận lộc</h3><p class="modal-message">Chọn một tài khoản mạng xã hội để bắt đầu. Không cần tạo mật khẩu mới.</p><div class="auth-links"><a class="primary-button" href="${appPath("/auth/google")}">Đăng nhập bằng Google <span>↗</span></a><a class="outline-button" href="${appPath("/auth/facebook")}">Đăng nhập bằng Facebook</a></div><small class="auth-note">Chúng tôi chỉ lưu thông tin cần thiết để tạo phiên chơi.</small></div></div>`,
  );
  $("#closeAuth").addEventListener("click", () => $("#authModal")?.remove());
}

let sessionCheck;
function checkSession() {
  sessionCheck ??= api("/api/auth/me")
    .then(renderAccount)
    .catch((error) => {
      sessionCheck = undefined;
      throw error;
    });
  return sessionCheck;
}

async function requireLogin() {
  try {
    await checkSession();
  } catch {
    toast("Chưa kiểm tra được phiên đăng nhập. Bạn bấm thử lại nhé.");
    return false;
  }
  if (loggedIn) return true;
  mountAuth();
  $("#authModal").hidden = false;
  toast("Hãy đăng nhập để mở lộc nhé");
  return false;
}

function renderAccount(auth) {
  if (auth.shareOrigin) shareOrigin = auth.shareOrigin;
  recipient = auth.user?.name?.trim() || "bạn";
  currentUserId = auth.user?.id ?? null;
  loggedIn = Boolean(auth.authenticated);
  const node = $("#accountStatus");
  if (!node) return;
  node.innerHTML = auth.authenticated
    ? '<button class="account-logout" id="logoutButton" type="button">Đăng xuất</button>'
    : '<button class="account-login" id="loginHeaderButton" type="button">Đăng nhập</button>';
  if (auth.authenticated)
    $("#logoutButton").addEventListener("click", async () => {
      try {
        await api("/api/auth/logout", { method: "POST" });
        window.location.replace(appPath("/"));
      } catch (error) {
        toast(error.message);
      }
    });
  else $("#loginHeaderButton").addEventListener("click", requireLogin);
}

function selectEnvelope(tag) {
  selectedEnvelope = tag;
  const meta = envelopeMeta[tag];
  $$("[data-envelope]").forEach((item) =>
    item.classList.toggle("is-selected", item.dataset.envelope === tag),
  );
  const status = $("#selectionStatus");
  if (status) {
    status.textContent = `${meta.label} · ${meta.desc}`;
    status.classList.add("is-ready");
  }
}

function makeEnvelopes() {
  const packets = [
    ["Lộc", "Lộc đầy nhà"],
    ["Tài", "Tài rộng mở"],
    ["Phúc", "Phúc sum vầy"],
    ["Hỷ", "Tin vui gõ cửa"],
    ["An", "An trọn năm"],
    ["Phát", "Vạn sự hanh thông"],
  ];
  $("#envelopeGrid").innerHTML = packets
    .map(
      ([label, wish], index) => `
    <button class="mini-envelope" data-index="${index}" type="button" aria-pressed="false">
      <b>${label}</b><small>${wish}</small>
    </button>`,
    )
    .join("");
}

function isRewardStockEmpty() {
  return rewardCatalogReady && (!rewardCatalog.length ||
    rewardCatalog.every((item) => Number(item.stock) <= 0));
}

function updateRewardAvailability() {
  const soldOut = isRewardStockEmpty();
  const status = $("#selectionStatus");
  if (status) {
    status.classList.toggle("is-sold-out", soldOut);
    if (soldOut) status.textContent = "Đã hết phần thưởng, hẹn bạn năm sau nhé.";
  }
  $$(".mini-envelope").forEach((card) => {
    card.setAttribute("aria-disabled", String(soldOut));
  });
  return soldOut;
}

function setupBlessingGate() {
  const gate = $("#blessingGate");
  if (!gate) return;
  $$("[data-blessing]", gate).forEach((button) =>
    button.addEventListener("click", () => {
      $("#blessingInput").value = button.dataset.blessing;
      $("#blessingInput").dispatchEvent(new Event("input"));
    }),
  );
  const input = $("#blessingInput");
  input.addEventListener("input", () => {
    $("#blessingCount").textContent = input.value.length + "/180";
    $("#blessingStatus").textContent = "";
    $$("[data-blessing]", gate).forEach((option) =>
      option.setAttribute(
        "aria-pressed",
        String(input.value === option.dataset.blessing),
      ),
    );
  });
  $(".modal-close", gate).addEventListener("click", () => gate.close());
  gate.addEventListener("click", (event) => {
    if (event.target === gate) gate.close();
  });
  $("#wishForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const card = $(".mini-envelope.is-selected");
    if (!gate.open || !card || rewardBusy || $(".mini-envelope.opened")) return;
    const blessing = input.value.normalize("NFC").trim();
    if (blessing.length < 4) {
      $("#blessingStatus").textContent = "Hãy nhập ít nhất 4 ký tự nhé.";
      input.focus();
      return;
    }
    gate.close();
    drawReward(card, blessing);
  });
}

async function revealPiece(host) {
  const piece = document.createElement("span");
  piece.className = "wish-slip";
  piece.setAttribute("aria-hidden", "true");
  piece.textContent = "✿\nMừng Xuân";
  host.append(piece);
  const frames = [
    { transform: "translateY(0)", clipPath: "inset(0 0 100%)", offset: 0 },
    {
      transform: "translateY(-36%)",
      clipPath: "inset(0 0 64%)",
      offset: 0.42,
    },
    { transform: "translateY(-94%)", clipPath: "inset(0 0 6%)", offset: 0.92 },
    { transform: "translateY(-94%)", clipPath: "inset(0 0 6%)" },
  ];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const motion = piece.animate(
    reduced ? [{ ...frames.at(-1), offset: 0 }, frames.at(-1)] : frames,
    {
      // Let the envelope shake first, then lift the wish slip at a steady pace.
      duration: reduced ? 120 : 950,
      delay: !reduced ? 1180 : 0,
      easing: "ease-in-out",
      fill: "both",
    },
  );
  await motion.finished;
}

async function drawReward(card, blessing) {
  if (rewardBusy) return;
  rewardBusy = true;
  $('#envelopeGrid').setAttribute('aria-busy','true');
  $('#selectionStatus').textContent = 'Đang mở bao lì xì của bạn…';
  card.scrollIntoView({ block: "center", behavior: "instant" });
  card.classList.add("opened");
  audioManager.playSfx("lixi");
  try {
    const [reward] = await Promise.all([
      api("/api/draw/reward", {
        method: "POST",
        body: JSON.stringify({ blessing, envelope_tag: selectedEnvelope, envelope_index: Number(card.dataset.index) }),
      }),
      revealPiece(card),
    ]);
    activeReward = {...reward, envelope_index:Number(card.dataset.index)};
    rewardPeelFinished = false;
    const revealKey = rewardRevealKey(activeReward);
    if (revealKey) {
      try { localStorage.removeItem(revealKey); } catch {}
    }
    pendingEnvelopeReveal = { card, reward:activeReward, availableRewards:rewardCatalog };
    showRewardResult(card, activeReward);
    loadHistory().catch(() => {});
  } catch (error) {
    // The draw may have committed even if the response was interrupted.
    try {
      if (!await restoreReward()) {
        if (error.message.includes("Kho lì xì đã hết")) {
          try {
            rewardCatalog = await api("/api/rewards");
            rewardCatalogReady = true;
          } catch {}
          updateRewardAvailability();
          toast("Đã hết phần thưởng, hẹn bạn năm sau nhé.");
        } else toast(error.message);
      }
      else showRewardResult($('.mini-envelope.is-selected'), activeReward);
    } catch { toast('Chưa kiểm tra được kết quả. Tải lại trang để xem lì xì đã nhận.'); }
  } finally {
    card.querySelector(".wish-slip")?.remove();
    card.classList.remove("opened");
    rewardBusy = false;
    $('#envelopeGrid').setAttribute('aria-busy','false');
  }
}

function showRewardResult(card, reward) {
    const label = $('b', card).textContent;
    const wish =
      reward.message.trim() || "Chúc bạn năm mới bình an, vạn sự như ý!";
    latestResult = `${reward.title}: ${money(reward.amount)}. ${wish}`;
    openModal(
      `
      <p class="eyebrow">Phong bao ${escapeHTML(label)} · Đinh Mùi 2027</p>
      <div class="modal-amount">${money(reward.amount)}</div>
      <h3 id="modalTitle" class="modal-title">${escapeHTML(reward.title)}</h3>
      <div class="recipient-wish">
        <strong>Đức gửi tặng ${escapeHTML(recipient)}</strong>
        <p class="modal-message">${escapeHTML(wish)}</p>
      </div>
      <p class="gift-code">Mã lộc <b>${escapeHTML(reward.code)}</b></p>
      <p class="share-label">Chia sẻ kết quả</p><p id="shareNote" role="status" hidden></p>`,
      reward,
    );
}

function restoreReward() {
  if (rewardRecovery) return rewardRecovery;
  rewardRecovery = (async () => {
    const reward = await api('/api/draw/reward/current');
    rewardStateChecked = true;
    if (!reward) return false;
    activeReward = reward;
    const revealKey = rewardRevealKey(reward);
    try { rewardPeelFinished = Boolean(revealKey && localStorage.getItem(revealKey) === '1'); }
    catch { rewardPeelFinished = false; }
    const card = $(`.mini-envelope[data-index="${reward.envelope_index}"]`);
    $$('.mini-envelope').forEach(node => node.classList.toggle('is-selected',node === card));
    pendingEnvelopeReveal = {card,reward,availableRewards:rewardCatalog};
    revealEnvelopes();
    return true;
  })().finally(() => { rewardRecovery = null; });
  return rewardRecovery;
}

function rewardRevealKey(reward) {
  return currentUserId != null && reward?.id != null
    ? `lixi_reward_revealed_${currentUserId}_${reward.id}`
    : null;
}

function openModal(content, reward = null) {
  paperPeelCleanup?.();
  paperPeelCleanup = null;
  rewardShare = reward;
  $("#modalContent").innerHTML = content;
  $('#downloadResult').textContent = reward ? 'Nhập STK để nhận lì xì' : 'Tải kết quả ↓';
  $("#resultModal").classList.toggle("reward-result", Boolean(reward));
  $("#copyResult").hidden = Boolean(reward);
  $("#shareTikTok").hidden = !reward;
  $("#shareFacebook").hidden = !reward;
  $("#resultModal").hidden = false;
  if (reward) setupRewardPaperPeel();
  $("#closeModal").focus({ preventScroll: true });
}

function setupRewardPaperPeel() {
  const modal = $("#resultModal .result-modal");
  const overlay = document.createElement("div");
  overlay.className = "paper-peel-overlay";
  overlay.setAttribute("aria-label", "Lớp giấy che lời chúc lì xì");

  overlay.innerHTML = `<div class="paper-peel-copy" aria-hidden="true">
    <span class="paper-peel-seal"></span>
    <h3>Lộc Đầu Xuân</h3>
    <p>Một chút lộc · Một lời chúc</p>
    <small>Kéo góc dưới bên phải sang trái để mở thiệp</small>
    </div><button class="paper-peel-handle" type="button" aria-label="Kéo hoặc nhấn góc dưới bên phải để mở thiệp lì xì"><span aria-hidden="true">↖</span></button>`;
  modal.append(overlay);
  const handle = overlay.querySelector(".paper-peel-handle");
  let startX = 0;
  let startY = 0;
  let progress = 0;
  let dragging = false;
  let moved = false;
  let suppressClick = false;
  let removed = false;
  let finishTimer = 0;
  const face = document.createElement("div");
  face.className = "paper-front";
  face.append(overlay.firstElementChild);
  const fold = document.createElement("div");
  fold.className = "paper-back";
  const shadow = document.createElement("div");
  shadow.className = "fold-shadow";
  shadow.append(fold);
  overlay.prepend(face, shadow);
  handle.textContent = "";
  modal.scrollTop = 0;
  modal.classList.add("peeling");
  const controls = [$("#modalContent"), modal.querySelector(".modal-actions")];
  controls.forEach(node => node.inert = true);
  const clearPaper = () => {
    overlay.remove();
    modal.classList.remove("peeling");
    controls.forEach(node => node.inert = false);
  };
  // The lower edge leads the top edge as the page turns around its left spine.
  let pointerId = null;
  let grabX = 0, grabY = 0;
  let offsetX = 0, offsetY = 0;
  let tipX, tipY;
  const setProgress = (next, shiftX = 0, shiftY = 0, followPointer = false) => {
    progress = Math.max(0, Math.min(1, next));
    const w = overlay.clientWidth, h = overlay.clientHeight;
    // Reflect the sheet across the perpendicular bisector of the corner's travel.
    const naturalX = (w - 30) * (1 - 2 * progress);
    const naturalY = h - 30 * (1 - progress) - h * .09 * Math.sin(progress * Math.PI);
    offsetX = followPointer ? shiftX - naturalX : shiftX;
    offsetY = followPointer ? shiftY - naturalY : shiftY;
    tipX = naturalX + offsetX;
    tipY = naturalY + offsetY;
    const dx = w - tipX, dy = h - tipY;
    const length = Math.hypot(dx, dy);
    const nx = dx / length, ny = dy / length;
    const left = w - length / (2 * nx);
    const top = left + h * ny / nx;
    const upper = top > w ? h - length / (2 * ny) : 0;
    const edge = left+'px '+h+'px,'+Math.min(w,top)+'px '+upper+'px';
    const topEdge = upper > 0 ? ',100% 0' : '';
    const frontClip = 'polygon(0 0,0 100%,'+edge+topEdge+')';
    const foldClip = 'polygon('+edge+',100% '+upper+'px,100% 100%)';
    face.style.clipPath = face.style.webkitClipPath = frontClip;
    fold.style.clipPath = fold.style.webkitClipPath = foldClip;
    const xx = 1 - 2*nx*nx, xy = -2*nx*ny;
    fold.style.transform = 'matrix('+[xx,xy,xy,-xx,tipX-xx*w-xy*h,tipY-xy*w+xx*h].join(',')+')';
    fold.style.setProperty('--angle', (90 + Math.atan2(dy,dx)*180/Math.PI)+'deg');
    fold.style.setProperty('--edge', (w*nx+h*ny-length/2)+'px');
    fold.style.setProperty('--shade', Math.min(52,length*.4)+'px');
    handle.style.transform = 'translate('+(tipX+30-w)+'px,'+(tipY+30-h)+'px)';
    overlay.style.setProperty('--copy-opacity', Math.min(1,(1-progress)*4));
  };
  let frame;
  const settle = target => {
    cancelAnimationFrame(frame);
    const from = progress;
    const fromX = offsetX, fromY = offsetY;
    const start = performance.now();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setProgress(target);
    function turn(now) {
      const t = Math.min(1, (now-start)/350);
      const remaining = (1-t)**3;
      setProgress(from + (target-from)*(1-remaining), fromX*remaining, fromY*remaining);
      if (t < 1) frame = requestAnimationFrame(turn);
    }
    frame = requestAnimationFrame(turn);
  };
  setProgress(0);
  const finish = () => {
    if (removed) return;
    removed = true;
    overlay.classList.remove("is-dragging");
    settle(1);
    handle.disabled = true;
    finishTimer = window.setTimeout(() => {
      clearPaper();
      if (rewardShare === activeReward && activeReward) {
        rewardPeelFinished = true;
        const revealKey = rewardRevealKey(activeReward);
        if (revealKey) {
          try { localStorage.setItem(revealKey, '1'); } catch {}
        }
        revealEnvelopes();
      }
      $("#closeModal").focus({preventScroll:true});
      celebrateReward();
    }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 370);
  };
  const onPointerDown = (event) => {
    if (removed || dragging || event.button > 0) return;
    pointerId = event.pointerId;
    const bounds = overlay.getBoundingClientRect();
    grabX = event.clientX - bounds.left - tipX;
    grabY = event.clientY - bounds.top - tipY;
    event.preventDefault();
    cancelAnimationFrame(frame);
    dragging = true;
    moved = false;
    suppressClick = false;
    startX = event.clientX;
    startY = event.clientY;
    overlay.classList.add("is-dragging");
    handle.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event) => {
    if (!dragging || removed || event.pointerId !== pointerId) return;
    if (Math.hypot(startX-event.clientX, startY-event.clientY) > 7) moved = true;
    const rect = overlay.getBoundingClientRect();
    const x = Math.max(-rect.width*.8, Math.min(rect.width-30, event.clientX-rect.left-grabX));
    const dx = rect.width-x;
    // A nearly vertical swipe can put the fold line beyond the left edge on Android.
    // Limit only that invalid region; normal diagonal swipes still follow the finger.
    const maxDy = Math.max(4, Math.sqrt(Math.max(0, 2*rect.width*dx-dx*dx))-2);
    const y = Math.max(rect.height-maxDy, Math.min(rect.height-4, event.clientY-rect.top-grabY));
    const next = Math.min(.95, Math.max(0,(rect.width-30-x + (rect.height-30-y)*.32)/(2*(rect.width-30))));
    setProgress(next, x, y, true);
  };
  const onPointerUp = (event) => {
    if (!dragging || removed || event.pointerId !== pointerId) return;
    dragging = false;
    suppressClick = moved;
    overlay.classList.remove("is-dragging");
    if (event.type === "pointerup" && progress >= .22) finish();
    else settle(0);
    if (suppressClick) window.setTimeout(() => { suppressClick = false; }, 0);
  };
  const onClick = (event) => {
    if (suppressClick) { event.preventDefault(); return; }
    finish();
  };
  handle.addEventListener("pointerdown", onPointerDown);
  handle.addEventListener("pointermove", onPointerMove);
  handle.addEventListener("pointerup", onPointerUp);
  handle.addEventListener("pointercancel", onPointerUp);
  handle.addEventListener("click", onClick);
  paperPeelCleanup = () => {
    cancelAnimationFrame(frame);
    window.clearTimeout(finishTimer);
    handle.removeEventListener("pointerdown", onPointerDown);
    handle.removeEventListener("pointermove", onPointerMove);
    handle.removeEventListener("pointerup", onPointerUp);
    handle.removeEventListener("pointercancel", onPointerUp);
    handle.removeEventListener("click", onClick);
    clearPaper();
  };
}

function closeModal() {
  paperPeelCleanup?.();
  paperPeelCleanup = null;
  $("#resultModal").hidden = true;
  revealEnvelopes();
}
function revealEnvelopes() {
  if (!pendingEnvelopeReveal) return;
  const { card, reward, availableRewards } = pendingEnvelopeReveal;
  if (!rewardPeelFinished) {
    $$(".mini-envelope").forEach((envelope) => {
      const chosen = envelope === card;
      envelope.querySelector('.envelope-amount')?.remove();
      envelope.classList.remove('amount-revealed');
      envelope.classList.toggle('awaiting-reveal', chosen);
      envelope.disabled = !chosen;
      envelope.classList.toggle('is-received', chosen);
      envelope.setAttribute('aria-label', chosen ? 'Mừng Xuân · Chạm để mở thiệp lì xì' : 'Bao lì xì đã có người chọn');
      envelope.querySelector('.wish-slip-pending')?.remove();
      if (chosen) {
        const slip = document.createElement('span');
        slip.className = 'wish-slip wish-slip-pending';
        slip.setAttribute('aria-hidden', 'true');
        slip.textContent = '✿\nMừng Xuân';
        envelope.append(slip);
        $("small", envelope).textContent = 'Chạm để mở thiệp';
      }
    });
    $("#selectionStatus").textContent = "Mừng Xuân! Chạm bao đã chọn rồi mở thiệp để xem mệnh giá.";
    return;
  }
  pendingEnvelopeReveal = null;
  const amounts = [
    ...new Set(
      availableRewards
        .map((item) => Number(item.amount))
        .filter((amount) => Number.isFinite(amount) && amount >= 0),
    ),
  ].sort((a, b) => b - a);
  let referenceIndex = 0;
  $$(".mini-envelope").forEach((envelope, index) => {
    const chosen = envelope === card;
    const amount = chosen
      ? Number(reward.amount)
      : amounts.length
        ? amounts[referenceIndex++ % amounts.length]
        : null;
    envelope.querySelector('.envelope-amount')?.remove();
    envelope.querySelector('.wish-slip-pending')?.remove();
    envelope.classList.remove('awaiting-reveal');
    envelope.disabled = !chosen;
    envelope.classList.toggle('is-received', chosen);
    envelope.setAttribute('aria-label', chosen ? 'Xem lại lì xì đã nhận' : 'Mức thưởng tham khảo');
    envelope.classList.add("amount-revealed");
    envelope.style.setProperty("--reveal-delay", `${index * 90}ms`);
    const value = document.createElement("span");
    value.className = "envelope-amount";
    const caption = document.createElement("span");
    caption.className = "envelope-amount-label";
    caption.textContent = chosen ? "Bạn đã nhận" : "Còn Lại";
    const amountText = document.createElement("span");
    amountText.textContent =
      amount !== null && Number.isFinite(amount)
        ? money(amount)
        : "Chưa có dữ liệu";
    value.append(caption, amountText);
    envelope.append(value);
    $("small", envelope).textContent = chosen
      ? "Bạn đã nhận"
      : "Mức thưởng tham khảo";
  });
  $("#selectionStatus").textContent =
    "Các mệnh giá tham khảo trong kho · Bạn đã nhận " + money(reward.amount);
}

// Frames 0–1 shake in CSS. Play the remaining GIF frames once, ending on the ground.
async function playFortuneFall(tube) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const frames = tube.querySelectorAll("img");
  for (const index of reduced ? [5] : [2, 3, 4, 5]) {
    frames[index - 1].classList.remove("show-frame");
    frames[index].classList.add("show-frame");
    await new Promise((resolve) => setTimeout(resolve, 450));
  }
}

async function drawFortune() {
  if (document.querySelector("#drawFortune").disabled) return;
  if (!fortunes.length) return toast("Chưa tải được các quẻ đầu năm.");
  $(".fortune-center").scrollIntoView({ block: "center", behavior: "instant" });
  const button = $("#drawFortune");
  const tube = $(".fortune-tube");
  button.disabled = true;
  tube.classList.add("shaking");
  audioManager.playSfx("shake", true);
  $("#fortuneHint").textContent = "Ống xăm đang tìm quẻ dành cho bạn...";
  try {
    await new Promise((resolve) => setTimeout(resolve, 2800));
    tube.classList.remove("shaking");
    audioManager.stopSfx("shake");
    const chosen = fortunes[Math.floor(Math.random() * fortunes.length)];
    const [outcome] = await Promise.allSettled([
      api("/api/draw/fortune", {
        method: "POST",
        body: JSON.stringify({ id: chosen.id }),
      }),
      playFortuneFall(tube),
    ]);
    if (outcome.status === "rejected") throw outcome.reason;
    const result = outcome.value;
    latestResult = `${result.title}: ${result.text}`;
    openModal(
      `<p class="eyebrow">${escapeHTML(result.category)} · LÁ QUẺ ĐẦU NĂM</p><div class="fortune-symbol">${escapeHTML(result.icon)}</div><h3 id="modalTitle" class="modal-title">${escapeHTML(result.title)}</h3><p class="modal-message">${escapeHTML(result.text)}</p>`,
    );
    await loadHistory();
    $("#fortuneHint").textContent = "Quẻ đã mở, chúc bạn một năm hanh thông.";
  } catch (error) {
    toast(error.message);
    $("#fortuneHint").textContent = "Chưa mở được quẻ, bạn thử lại nhé.";
  } finally {
    tube.querySelector(".show-frame")?.classList.remove("show-frame");
    tube.classList.remove("shaking");
    audioManager.stopSfx("shake");
    button.disabled = false;
  }
}

function startHistoryTimer() {
  clearInterval(historyTimer);
  if (document.hidden) return;
  if (document.querySelector(".history-carousel:is(:hover, :focus-within)"))
    return;
  if ($$(".history-item", $("#historyList")).length > 1)
    historyTimer = setInterval(
      () => showHistorySlide(historyIndex + 1, false),
      6000,
    );
}
function showHistorySlide(index, restart = true) {
  const list = $("#historyList");
  const slides = $$(".history-item", list);
  if (!slides.length) return;
  historyIndex = (index + slides.length) % slides.length;
  list.style.transform = `translateX(-${historyIndex * 100}%)`;
  $$("#historyDots button").forEach((dot, i) => {
    dot.classList.toggle("active", i === historyIndex);
    slides[i].classList.toggle("is-current", i === historyIndex);
    dot.setAttribute("aria-current", String(i === historyIndex));
  });
  if (restart) startHistoryTimer();
}
function setupHistory() {
  const list = $("#historyList");
  const dots = $("#historyDots");
  const slides = $$(".history-item", list);
  historyIndex = 0;
  document
    .querySelectorAll(".history-arrow")
    .forEach((button) => (button.disabled = slides.length < 2));
  dots.innerHTML = slides
    .map(
      (_, i) =>
        `<button type="button" class="${i === 0 ? "active" : ""}" aria-label="Xem dấu ấn ${i + 1}" aria-current="${i === 0}"></button>`,
    )
    .join("");
  $$("#historyDots button").forEach((dot, i) => {
    dot.onclick = () => showHistorySlide(i);
  });
  $("#historyPrev").onclick = () => showHistorySlide(historyIndex - 1);
  $("#historyNext").onclick = () => showHistorySlide(historyIndex + 1);
  const viewport = $(".history-carousel");
  viewport.onmouseenter = () => clearInterval(historyTimer);
  viewport.onmouseleave = startHistoryTimer;
  viewport.onfocusin = () => clearInterval(historyTimer);
  viewport.onfocusout = (event) => {
    if (!viewport.contains(event.relatedTarget)) startHistoryTimer();
  };
  showHistorySlide(0, false);
  startHistoryTimer();
}
async function loadHistory() {
  const items = await api("/api/history");
  $("#historyList").innerHTML = items.length
    ? items
        .map((item) => {
          const isLixi = item.type === "lixi";
          const actor =
            item.user_name ||
            item.user_email ||
            (item.user_provider
              ? `Tài khoản ${item.user_provider}`
              : "Người chơi");
          const action = isLixi ? "vừa nhận lì xì" : "vừa gieo quẻ";
          const date = new Date(`${item.created_at}Z`).toLocaleString("vi-VN");
          return `<article class="history-item"><span class="history-icon" aria-hidden="true">${isLixi ? "✿" : "☯"}</span><div class="history-copy"><b>${escapeHTML(actor)} ${action}</b><small><span>${escapeHTML(item.item_title)}</span><span class="history-time">${date}</span></small>${item.blessing ? `<p class="history-blessing">“${escapeHTML(item.blessing)}”</p>` : ""}</div><span class="history-value" aria-label="${isLixi ? "Số tiền" : "Kết quả"}">${isLixi ? money(item.item_value) : escapeHTML(item.item_value)}</span></article>`;
        })
        .join("")
    : '<div class="empty-history">Chưa có dấu ấn nào. Hãy rút lì xì hoặc gieo quẻ nhé.</div>';
  setupHistory();
}

function activateTab(tab) {
  $$(".mode-tab").forEach((item) => {
    item.classList.remove("active");
    item.setAttribute("aria-selected", "false");
  });
  $$(".tab-panel").forEach((panel) => {
    panel.classList.remove("active");
    panel.hidden = true;
  });
  tab.classList.add("active");
  tab.setAttribute("aria-selected", "true");
  const panel = $(`#${tab.dataset.tab}Panel`);
  panel.classList.add("active");
  panel.hidden = false;
  if (panel.id === 'fortunePanel') {
    panel.querySelectorAll('.fortune-tube img').forEach(img => img.loading = 'eager');
  }
}
function setupTabs() {
  $$(".mode-tab").forEach((tab) =>
    tab.addEventListener("click", () => activateTab(tab)),
  );
}
const menuButton = $(".mobile-menu");
function setMenuOpen(open) {
  menuButton.setAttribute("aria-expanded", String(open));
  menuButton.setAttribute("aria-label", open ? "Đóng menu" : "Mở menu");
  menuButton.textContent = open ? "×" : "☰";
  $(".main-nav").classList.toggle("is-open", open);
}
function closeMobileMenu() {
  if (menuButton.getAttribute("aria-expanded") === "true") setMenuOpen(false);
}
function openFortuneLink(event) {
  event.preventDefault();
  activateTab($("#fortuneTab"));
  closeMobileMenu();
  history.replaceState(null, "", "#fortunePanel");
  $("#play").scrollIntoView({ behavior: "smooth", block: "start" });
}
function celebrateReward() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const layer = document.createElement('div');
  layer.className = 'reward-fireworks';
  layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);
  for (let burst = 0; burst < 14; burst++) {
    for (let index = 0; index < 28; index++) {
      const spark = document.createElement('i');
      const angle = index / 28 * Math.PI * 2;
      const radius = Math.min(innerWidth * .32, 230) * (index % 2 ? 1 : .7);
      spark.style.left = `${[20, 80, 50, 15, 85, 50][burst % 6]}%`;
      spark.style.top = `${[28, 28, 18, 60, 60, 38][burst % 6]}%`;
      spark.style.setProperty('--spark-x', `${Math.cos(angle) * radius}px`);
      spark.style.setProperty('--spark-y', `${Math.sin(angle) * radius}px`);
      spark.style.setProperty('--spark-angle', `${angle}rad`);
      spark.style.setProperty('--spark-delay', `${burst * 450}ms`);
      layer.append(spark);
    }
  }
  setTimeout(() => layer.remove(), 8000);
}

function setupCanvas() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = $("#festiveCanvas");
  const context = canvas.getContext("2d");
  let particles = [];
  const resize = () => {
    const scale = Math.min(devicePixelRatio, 2);
    canvas.width = innerWidth * scale;
    canvas.height = innerHeight * scale;
    context.setTransform(scale, 0, 0, scale, 0, 0);
  };
  const seed = () => {
    particles = Array.from({ length: 24 }, () => ({
      x: Math.random() * innerWidth,
      y: Math.random() * innerHeight,
      size: 2 + Math.random() * 3,
      speed: 0.15 + Math.random() * 0.4,
      drift: Math.random() * 2 - 1,
      color: Math.random() > 0.5 ? "#d9a84e" : "#d77864",
      angle: Math.random() * 6,
    }));
  };
  let last = 0;
  const draw = now => {
    requestAnimationFrame(draw);
    const elapsed = now - last;
    if (elapsed < 32) return;
    const step = Math.min(elapsed, 64) * .06;
    last = now;
    context.clearRect(0, 0, innerWidth, innerHeight);
    particles.forEach((p) => {
      p.y += p.speed * step;
      p.x += (Math.sin(p.angle) * 0.2 + p.drift * 0.05) * step;
      p.angle += 0.01 * step;
      if (p.y > innerHeight + 8) p.y = -8;
      context.save();
      context.translate(p.x, p.y);
      context.rotate(p.angle);
      context.fillStyle = p.color;
      context.globalAlpha = 0.45;
      context.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      context.restore();
    });
  };
  resize();
  seed();
  addEventListener("resize", () => {
    resize();
    seed();
  });
  requestAnimationFrame(draw);
}
function resultCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  const ctx = canvas.getContext("2d");
  const font = "32px Arial";
  ctx.font = font;
  const lines = [];
  for (const word of (rewardShare?.message || latestResult).split(/\s+/)) {
    const next = [lines.at(-1), word].filter(Boolean).join(" ");
    if (!lines.length || ctx.measureText(next).width > 990) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  canvas.height = Math.max(760, 530 + lines.length * 48);
  ctx.fillStyle = "#741c2b";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#f0d28a";
  ctx.lineWidth = 3;
  ctx.strokeRect(30, 30, 1140, canvas.height - 60);
  ctx.textAlign = "center";
  ctx.fillStyle = "#f0d28a";
  ctx.font = '600 32px "Noto Serif", "Times New Roman", serif';
  ctx.fillText("✿  LỘC ĐẦU XUÂN  ✿", 600, 133);
  ctx.font = "bold 84px Georgia";
  if (rewardShare) ctx.fillText(money(rewardShare.amount), 600, 275, 1000);
  ctx.fillStyle = "#fff8eb";
  ctx.font = '600 48px "Noto Serif", "Times New Roman", serif';
  ctx.fillText(
    rewardShare?.title || "Lời chúc dành cho bạn",
    600,
    rewardShare ? 365 : 265,
    1000,
  );
  ctx.font = font;
  lines.forEach((line, i) =>
    ctx.fillText(line, 600, (rewardShare ? 470 : 380) + i * 48, 1000),
  );
  return canvas;
}

async function storyCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1440;
  const ctx = canvas.getContext('2d');
  const read = (selector, fallback) => $('#modalContent ' + selector)?.textContent.trim() || fallback;
  const heading = read('.eyebrow', 'Phong bao Lộc · Đinh Mùi 2027');
  const greeting = read('.recipient-wish strong', 'Đức gửi tặng ' + recipient);
  const wish = read('.modal-message', rewardShare.message || latestResult);
  const mai = new Image();
  mai.src = appPath('/images/bo-background-li-xi-tet/02-envelope-background.png');
  const seal = new Image();
  seal.src = appPath('/images/mui-seal.svg?v=3');
  const [maiReady, sealReady] = await Promise.all([
    mai.decode().then(() => true, () => false),
    seal.decode().then(() => true, () => false),
    document.fonts.ready,
  ]);

  // Keep the downloaded card visually in step with the reward result modal.
  ctx.beginPath();
  ctx.roundRect(0, 0, 1080, 1440, 48);
  ctx.clip();
  const paper = ctx.createRadialGradient(540, 620, 180, 540, 700, 1000);
  paper.addColorStop(0, '#fffdf7');
  paper.addColorStop(1, '#fcf3e2');
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, 1080, 1440);
  if (maiReady) {
    const imageWidth = 1566;
    const imageHeight = imageWidth * mai.naturalHeight / mai.naturalWidth;
    ctx.globalAlpha = .25;
    ctx.drawImage(mai, 0, 0, imageWidth, imageHeight);
    ctx.drawImage(mai, 1080 - imageWidth, 1440 - imageHeight, imageWidth, imageHeight);
    ctx.globalAlpha = 1;
  }
  ctx.strokeStyle = '#d6c3a4';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, 1060, 1420);
  ctx.strokeStyle = '#fffaf0';
  ctx.lineWidth = 15;
  ctx.strokeRect(24, 24, 1032, 1392);
  ctx.strokeStyle = '#d6c3a466';
  ctx.lineWidth = 2;
  ctx.strokeRect(33, 33, 1014, 1374);

  ctx.textAlign = 'center';
  function line(label, y, font, color = '#8a2032', width = 900) {
    ctx.fillStyle = color;
    ctx.font = font;
    ctx.fillText(label, 540, y, width);
  }
  ctx.fillStyle = '#802637';
  ctx.beginPath();
  ctx.arc(540, 133, 58, 0, Math.PI * 2);
  ctx.fill();
  if (sealReady) ctx.drawImage(seal, 494, 87, 92, 92);
  else line('✦', 153, '56px Georgia', '#f8dfa6');
  line(heading.toUpperCase(), 270, '700 31px "Be Vietnam Pro", Arial, sans-serif', '#846443', 880);
  line(money(rewardShare.amount), 430, '500 153px "Noto Serif", Georgia, serif', '#821f2e', 890);
  line(rewardShare.title, 525, 'italic 500 70px "Noto Serif", Georgia, serif', '#7c1a29', 900);

  const scroll = ctx.createLinearGradient(76, 0, 1004, 0);
  scroll.addColorStop(0, '#ede0c9');
  scroll.addColorStop(.05, '#faf2e2');
  scroll.addColorStop(.32, '#fffbf1');
  scroll.addColorStop(.68, '#fffbf1');
  scroll.addColorStop(.95, '#faf2e2');
  scroll.addColorStop(1, '#ede0c9');
  ctx.fillStyle = scroll;
  ctx.fillRect(78, 604, 924, 470);
  ctx.strokeStyle = '#dec8a480';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(78, 604);
  ctx.lineTo(1002, 604);
  ctx.moveTo(78, 1074);
  ctx.lineTo(1002, 1074);
  ctx.stroke();
  for (const x of [66, 985]) {
    const roller = ctx.createLinearGradient(x, 0, x + 28, 0);
    roller.addColorStop(0, '#e5d0aa');
    roller.addColorStop(.5, '#fff9ea');
    roller.addColorStop(1, '#e5d0aa');
    ctx.fillStyle = roller;
    ctx.beginPath();
    ctx.roundRect(x, 599, 28, 480, 12);
    ctx.fill();
    ctx.strokeStyle = '#d4ba8c99';
    ctx.stroke();
  }
  line(greeting, 693, '600 38px "Be Vietnam Pro", Arial, sans-serif', '#862e37', 830);
  ctx.strokeStyle = '#d3b37b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(420, 742);
  ctx.lineTo(508, 742);
  ctx.moveTo(572, 742);
  ctx.lineTo(660, 742);
  ctx.stroke();
  line('✦', 753, '30px Georgia', '#bc9251');

  const words = wish.split(/\s+/);
  let lines;
  let size = 52;
  do {
    lines = [];
    ctx.font = '500 ' + size + 'px "Noto Serif", Georgia, serif';
    for (const word of words) {
      const next = [lines.at(-1), word].filter(Boolean).join(' ');
      if (!lines.length || ctx.measureText(next).width > 790) lines.push(word);
      else lines[lines.length - 1] = next;
    }
    if (lines.length * size * 1.5 <= 220 || size <= 22) break;
    size -= 2;
  } while (true);
  lines.forEach((phrase, i) => line(phrase, 892 + (i - (lines.length - 1)/2) * size * 1.5, ctx.font, '#543831', 790));
  line('An khang · Thịnh vượng', 1270, 'italic 500 49px "Noto Serif", Georgia, serif', '#8b5b41');
  return canvas;
}

function saveCard(canvas, name) {
  const link = document.createElement("a");
  link.download = name;
  link.href = canvas.toDataURL("image/png");
  link.click();
}

function downloadResult() {
  saveCard(resultCanvas(), "loc-dau-xuan.png");
}

const testShare = new URLSearchParams(location.search).has("test-share");

async function previewGift(platform) {
  const dialog = $("#desktopShare");
  dialog.classList.add('tikTokPreview');
  dialog.addEventListener('close', () => dialog.classList.remove('tikTokPreview'), {once:true});
  const canvas = await storyCanvas();
  if ($('#resultModal').hidden || dialog.open) return;
  $("#previewTitle").textContent =
    "Chia sẻ lên " + platform + (testShare ? " · Bản thử" : "");
  $("#previewImage").replaceChildren(canvas);
  $("#previewHelp").textContent =
    "Lưu ảnh rồi chọn ảnh trong ứng dụng " + platform + " để đăng.";
  const save = () => saveCard(canvas, "tin-loc-dau-xuan.png");
  $("#savePreview").onclick = save;
  $("#sendPreview").textContent = "Tải ảnh và mở " + platform + " ↗";
  $("#sendPreview").onclick = () => {
    save();
    window.open(
      platform === 'Facebook' ? 'https://www.facebook.com/' : 'https://www.tiktok.com/',
      "_blank",
      "noopener,noreferrer",
    );
  };
  const native = $("#nativeShare");
  native.hidden = !(
    navigator.share &&
    navigator.canShare &&
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  );
  native.onclick = async () => {
    native.disabled = true;
    try {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve));
      if (!blob) throw Error("PNG");
      const files = [
        new File([blob], "loc-dau-xuan.png", { type: "image/png" }),
      ];
      if (!navigator.canShare({ files })) throw Error("PNG");
      await navigator.share({ files });
    } catch (error) {
      if (error.name !== "AbortError")
        $("#previewHelp").textContent =
          "Hãy tải ảnh và chọn ảnh vừa tải khi đăng trên " + platform + ".";
    } finally {
      native.disabled = false;
    }
  };
  native.textContent = 'Chia sẻ ảnh';
  $('#sendPreview').hidden = !native.hidden;
  if (!native.hidden) $('#previewHelp').textContent = 'Chọn ' + platform + ' trong danh sách ứng dụng rồi xác nhận đăng.';
  dialog.showModal();
}

for (const platform of ['Facebook', 'TikTok']) {
  $('#share' + platform).addEventListener('click', () => {
    previewGift(platform).catch(() => toast('Chưa tạo được ảnh. Bạn thử lại nhé.'));
  });
}
if (testShare) {
  const sample = {
    id: "sample",
    amount: 50000,
    title: "Lộc đầu xuân · Bản thử",
    message: "Chúc bạn năm mới bình an, vạn sự như ý!",
  };
  openModal(
    `<p class="eyebrow">Thử chia sẻ · Không tính lượt</p>
    <div class="modal-amount">${money(sample.amount)}</div>
    <h3 class="modal-title" id="modalTitle">${sample.title}</h3>
    <p class="modal-message">${sample.message}</p>
    <p id="shareNote" hidden></p>`,
    sample,
  );
}
async function init() {
  updateSoundButton();
  audioManager.playBgm();
  setupTabs();
  setupBlessingGate();
  if ('requestIdleCallback' in window) window.requestIdleCallback(setupCanvas, {timeout:1200});
  else requestAnimationFrame(setupCanvas);
  makeEnvelopes();
  await Promise.allSettled([
    checkSession(),
    api('/api/rewards').then(items => {
      rewardCatalog = items;
      rewardCatalogReady = true;
      updateRewardAvailability();
    }),
    api("/api/fortunes").then((items) => {
      fortunes = items;
    }),
    loadHistory(),
  ]);
  if (loggedIn && !rewardStateChecked) await restoreReward().catch(() => toast('Chưa tải được lì xì đã nhận. Bạn có thể bấm lại để kiểm tra.'));
  if (location.hash === "#fortunePanel") {
    activateTab($("#fortuneTab"));
    $("#play").scrollIntoView({ block: "start" });
  }
}
$$('a[href="#fortunePanel"]').forEach((link) =>
  link.addEventListener("click", openFortuneLink),
);
$$(".main-nav a").forEach((link) =>
  link.addEventListener("click", closeMobileMenu),
);
$$('a[href="#play"]').forEach((link) =>
  link.addEventListener("click", () => activateTab($("#lixiTab"))),
);
const springWish = $(".spring-wish");
const defaultWish = [...springWish.childNodes];
function previewWish() {
  const choice =
    $(".wish-tags button:hover") ||
    $(".wish-tags button:focus-visible") ||
    $(".wish-tags .is-selected");
  if (choice) springWish.textContent = choice.dataset.wish;
  else springWish.replaceChildren(...defaultWish);
}
$$(".wish-tags button").forEach((button) => {
  for (const event of ["pointerenter", "pointerleave", "focus", "blur"]) {
    button.addEventListener(event, () => requestAnimationFrame(previewWish));
  }
});
$("#heroEnvelopeGrid").addEventListener("click", (event) => {
  const card = event.target.closest("[data-envelope]");
  if (!card) return;
  activateTab($("#lixiTab"));
  selectEnvelope(card.dataset.envelope);
  previewWish();
  $("#play").scrollIntoView({ behavior: "smooth", block: "start" });
});
$("#envelopeGrid").addEventListener("click", async (event) => {
  const card = event.target.closest(".mini-envelope");
  if (!card || card.disabled || envelopeBusy || rewardBusy || $('#blessingGate').open || !$('#resultModal').hidden) return;
  // Lock before the first await: rapid taps must share one opening flow.
  envelopeBusy = true;
  $('#envelopeGrid').setAttribute('aria-busy','true');
  try {
    if (updateRewardAvailability() && !activeReward) {
      toast("Đã hết phần thưởng, hẹn bạn năm sau nhé.");
      return;
    }
    if (!await requireLogin()) return;
    if (!rewardStateChecked) await restoreReward();
    if ($('#blessingGate').open || !$('#resultModal').hidden) return;
    if (activeReward) {
      showRewardResult($(`.mini-envelope[data-index="${activeReward.envelope_index}"]`), activeReward);
      return;
    }
    $$(".mini-envelope").forEach((item) => {
      item.classList.toggle("is-selected", item === card);
      item.setAttribute("aria-pressed", String(item === card));
    });
    $("#selectionStatus").textContent = "Bạn đã chọn bao " + $("b", card).textContent;
    $("#wishPacket").textContent = "✦  Phong bao " + $("b", card).textContent + "  ✦";
    $("#blessingStatus").textContent = "";
    $("#blessingGate").showModal();
  } catch (error) { toast('Chưa kiểm tra được lượt nhận. Vui lòng thử lại.'); }
  finally {
    envelopeBusy = false;
    $('#envelopeGrid').setAttribute('aria-busy','false');
  }
});
$("#drawFortune").addEventListener("click", async () => {
  if (await requireLogin()) drawFortune();
});
$("#closeModal").addEventListener("click", closeModal);
$("#resultModal").addEventListener("click", (event) => {
  if (event.target.id === "resultModal") closeModal();
});
$("#copyResult").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(latestResult);
    toast("Đã copy lời chúc");
  } catch {
    toast("Trình duyệt không cho phép copy");
  }
});
$("#downloadResult").addEventListener("click", () => rewardShare ? showPayouts() : downloadResult());
$("#clearHistory").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.classList.add("is-loading");
  button.disabled = true;
  try {
    await loadHistory();
  } catch (error) {
    toast(error.message);
  } finally {
    button.classList.remove("is-loading");
    button.disabled = false;
  }
});
$("#soundToggle").addEventListener("click", () => {
  if (soundOn && audioManager.blocked) {
    audioManager.playBgm();
    return;
  }
  soundOn = !soundOn;
  try { localStorage.setItem('lixi_sound_enabled', String(soundOn)); } catch {}
  updateSoundButton();
  if (soundOn) audioManager.playBgm();
  else {
    audioManager.pauseBgm();
    audioManager.stopAllSfx();
  }
  toast(soundOn ? "Đã bật nhạc và hiệu ứng" : "Đã tắt âm thanh");
});
// Audible autoplay may need a user gesture. Retry without resetting playback.
function startSoundAfterGesture(event) {
  if (event.target instanceof Element && event.target.closest('#soundToggle')) return;
  audioManager.playBgm();
}
for (const type of ['pointerdown', 'touchend', 'click', 'keydown']) {
  document.addEventListener(type, startSoundAfterGesture, {capture:true, passive:true});
}
window.addEventListener('pageshow', () => audioManager.playBgm());
document.addEventListener('visibilitychange', () => {
  startHistoryTimer();
  if (!document.hidden) audioManager.playBgm();
});
menuButton.addEventListener("click", () =>
  setMenuOpen(menuButton.getAttribute("aria-expanded") !== "true"),
);
document.addEventListener("click", (event) => {
  if (!event.target.closest(".main-nav, .mobile-menu")) closeMobileMenu();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$('#payoutDialog').open && !$("#resultModal").hidden) closeModal();
  if (
    event.key === "Escape" &&
    menuButton.getAttribute("aria-expanded") === "true"
  ) {
    closeMobileMenu();
    menuButton.focus();
  }
});
matchMedia("(max-width: 860px)").addEventListener("change", closeMobileMenu);
let payoutViewVersion = 0;
let payoutBackdropPress = false;
const payoutDialog = $('#payoutDialog');
function outsidePayout(event) {
  const box = payoutDialog.getBoundingClientRect();
  return event.target === payoutDialog && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom);
}
payoutDialog.addEventListener('pointerdown', event => { payoutBackdropPress = outsidePayout(event); });
payoutDialog.addEventListener('click', event => {
  if (event.target.closest('[data-payout-fortune]')) {
    payoutDialog.close();
    openFortuneLink(event);
    $('#drawFortune').focus({preventScroll:true});
    return;
  }
  if (event.target.closest('[data-close-payout]')) payoutDialog.close();
  if (payoutBackdropPress && outsidePayout(event)) payoutDialog.close();
  payoutBackdropPress = false;
});
payoutDialog.addEventListener('close', () => {
  payoutViewVersion++;
  payoutDialog.classList.remove('is-loading');
  $('#payoutList').setAttribute('aria-busy','false');
});
async function showPayouts({onlyIfOpen = false, submitted = false} = {}) {
  if (onlyIfOpen && !payoutDialog.open) return;
  if (!await requireLogin()) return;
  const dialog = $('#payoutDialog');
  if (onlyIfOpen && !dialog.open) return;
  if (!$('#resultModal').hidden) closeModal();
  const version = ++payoutViewVersion;
  dialog.classList.remove('is-submitted');
  dialog.classList.add('is-loading');
  $('#payoutList').setAttribute('aria-busy','true');
  $('#payoutList').innerHTML = `<div class="payout-loading"><span class="payout-loading-ring" aria-hidden="true"></span><strong>Đang chuẩn bị lộc của bạn</strong><p>Chờ một chút nhé, thông tin sắp sẵn sàng.</p><div class="payout-loading-preview" aria-hidden="true"><i></i><i></i><i></i></div></div>`;
  dialog.scrollTop = 0;
  if (!dialog.open) dialog.showModal();
  loadBankSuggestions().then(() => {
    if (dialog.open && document.activeElement?.name === 'bank') showBankSuggestions(document.activeElement);
  });
  try {
    const allRows = await api('/api/payouts');
    if (!dialog.open || version !== payoutViewVersion) return;
    const current = rewardShare?.draw_id || activeReward?.draw_id;
    const rows = current ? allRows.filter(row => Number(row.id) === Number(current)) : allRows.slice(0,1);
    dialog.classList.toggle('is-submitted', rows.length === 1 && Boolean(rows[0].status));
    $('#payoutList').innerHTML = rows.map(row => `<article class="payout-entry">
      <header class="payout-summary"><div><span class="payout-caption">LÌ XÌ DÀNH RIÊNG CHO BẠN</span><h3>${escapeHTML(row.item_title)}</h3></div><strong>${money(row.item_value)}</strong><span class="payout-summary-note">Một chút lộc xuân, gửi ngàn điều lành.</span></header>
      ${row.status ? `<div class="payout-confirmed"><span aria-hidden="true">✓</span><div><strong>${row.status === 'paid' ? 'Đã chuyển lì xì' : 'Đã nhận thông tin của bạn'}</strong><p>${row.status === 'paid' ? 'Lộc đã về, chúc bạn một năm an vui!' : 'Bạn chờ một chút xíu, Đức sẽ gửi lộc sớm nhé.'}</p></div></div>
        <dl class="payout-bank-receipt">${row.bank === 'QR_UPLOAD' ? '<div><dt>Nhận lì xì qua</dt><dd>Ảnh QR đã gửi</dd></div>' : `<div><dt>Ngân hàng</dt><dd>${escapeHTML(row.bank)}</dd></div><div><dt>Số tài khoản</dt><dd>${escapeHTML(row.account)}</dd></div><div><dt>Chủ tài khoản</dt><dd>${escapeHTML(row.holder)}</dd></div>`}${row.reference ? `<div><dt>Mã giao dịch</dt><dd>${escapeHTML(row.reference)}</dd></div>` : ''}</dl>
        ${row.status === 'pending' ? '<small class="payout-edit-note">Cần sửa thông tin? Liên hệ Đức trước khi chuyển khoản nhé.</small>' : ''}
        <div class="payout-followup"><p>Đón thêm một lời lành đầu năm?</p><div><button type="button" class="payout-done" data-payout-fortune>Thử gieo một quẻ <span aria-hidden="true">→</span></button><button type="button" class="payout-later" data-close-payout>Để sau</button></div></div>` :
      `<form class="payout-form" data-id="${Number(row.id)}">
        <div class="payout-form-title"><span>Thông tin nhận lì xì</span><small>Chuyển khoản ngân hàng</small></div>
        <div class="payout-methods" role="group" aria-label="Cách gửi thông tin nhận lì xì"><button type="button" data-payout-method="bank" aria-pressed="true">Nhập STK</button><button type="button" data-payout-method="qr" aria-pressed="false">Tải QR nhận tiền</button></div>
        <fieldset class="payout-bank-fields" data-method-panel="bank">
        <div class="payout-bank bank-combobox"><label><span><i>01</i> Ngân hàng</span><input name="bank" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="bankSuggestions" autocomplete="off" required minlength="2" maxlength="100" placeholder="Gõ tên hoặc viết tắt, ví dụ: MB, VCB"></label><div id="bankSuggestions" class="bank-suggestions" role="listbox" aria-label="Ngân hàng gợi ý" hidden></div></div>
        <label><span><i>02</i> Số tài khoản</span><input name="account" required inputmode="numeric" pattern="[0-9]{5,30}" maxlength="30" autocomplete="off" placeholder="Nhập số tài khoản của bạn"></label>
        <label><span><i>03</i> Tên chủ tài khoản</span><input name="holder" required minlength="2" maxlength="100" placeholder="NGUYEN VAN AN" spellcheck="false" autocapitalize="characters"><small>Tự chuyển thành IN HOA, không dấu.</small></label>
        </fieldset>
        <fieldset class="payout-qr-fields" data-method-panel="qr" disabled hidden><label class="payout-upload"><span>Ảnh QR nhận tiền của bạn</span><input type="file" name="qrFile" accept="image/png,image/jpeg,image/webp" required><small>PNG, JPG, WebP · ảnh gốc tối đa 5 MB. Web tự tối ưu ảnh trước khi gửi, không cắt mất QR.</small></label><div class="payout-qr-preview-wrap" hidden><img class="payout-qr-preview" alt="Ảnh QR nhận tiền bạn đã chọn"><button class="payout-qr-remove" type="button" data-remove-qr aria-label="Bỏ ảnh QR đã chọn" title="Bỏ ảnh QR đã chọn">×</button></div><p class="payout-upload-note" role="status"></p></fieldset>
        <p class="payout-hint">Kiểm tra đúng số tài khoản và tên người nhận trước khi gửi.</p>
        <p class="payout-submit-status" role="status" aria-live="polite" hidden></p>
        <button class="primary-button" type="submit">Gửi thông tin nhận lì xì <span aria-hidden="true">→</span></button>
      </form>`}</article>`).join('') || '<p>Bạn chưa nhận lì xì nào.</p>';
  } catch (error) { if (dialog.open && version === payoutViewVersion) $('#payoutList').textContent = submitted ? 'Đã gửi thông tin thành công, nhưng chưa tải lại được trạng thái. Đóng và mở lại để kiểm tra nhé, không cần gửi lại.' : error.message; }
  finally {
    if (version === payoutViewVersion) {
      dialog.classList.remove('is-loading');
      $('#payoutList').setAttribute('aria-busy','false');
    }
  }
}
function normalizeAccountHolder(value) {
  return String(value).normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'D').toUpperCase();
}
$('#payoutList').addEventListener('click', event => {
  const removeQr = event.target.closest('[data-remove-qr]');
  if (removeQr) {
    const form = removeQr.closest('.payout-form');
    form.querySelector('input[name="qrFile"]').value = '';
    form.qrImage = null;
    const preview = form.querySelector('.payout-qr-preview');
    preview.onload = preview.onerror = null;
    preview.removeAttribute('src');
    form.querySelector('.payout-qr-preview-wrap').hidden = true;
    form.querySelector('.payout-upload-note').textContent = 'Đã bỏ ảnh QR. Bạn có thể chọn ảnh khác.';
    form.querySelector('.payout-submit-status')?.setAttribute('hidden', '');
    return;
  }
  const button = event.target.closest('[data-payout-method]');
  if (!button) return;
  const form = button.closest('.payout-form');
  form.dataset.method = button.dataset.payoutMethod;
  form.querySelectorAll('[data-payout-method]').forEach(node => node.setAttribute('aria-pressed',String(node === button)));
  form.querySelectorAll('[data-method-panel]').forEach(panel => {
    panel.hidden = panel.disabled = panel.dataset.methodPanel !== button.dataset.payoutMethod;
  });
  hideBankSuggestions();
});
async function optimizeQrUpload(file) {
  if (!['image/png','image/jpeg','image/webp'].includes(file.type)) throw Error('Chỉ nhận ảnh PNG, JPG hoặc WebP. Bạn chọn lại ảnh QR từ ngân hàng nhé.');
  if (file.size > 5 * 1024 * 1024) throw Error(`Ảnh của bạn ${(file.size / 1024 / 1024).toFixed(1)} MB, vượt giới hạn 5 MB. Hãy chọn ảnh nhỏ hơn hoặc dùng Nhập STK.`);
  const asDataUrl = blob => new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error('Không đọc được ảnh. Bạn chọn lại nhé.'));
    reader.readAsDataURL(blob);
  });
  if (file.size <= 1024 * 1024) return asDataUrl(file);
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise((resolve,reject) => {
      image.onload = resolve;
      image.onerror = () => reject(Error('Ảnh bị lỗi hoặc không mở được. Hãy chọn lại ảnh QR khác.'));
      image.src = url;
    });
    const scale = Math.min(1,2000 / Math.max(image.naturalWidth,image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1,Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1,Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('Điện thoại chưa xử lý được ảnh. Bạn thử ảnh nhỏ hơn hoặc nhập STK nhé.');
    ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const encode = (type,quality) => new Promise(resolve => canvas.toBlob(resolve,type,quality));
    let optimized = await encode('image/png');
    if (optimized && optimized.size <= 1024 * 1024) return asDataUrl(optimized);
    for (const quality of [.92,.85,.76,.65]) {
      optimized = await encode('image/jpeg',quality);
      if (optimized && optimized.size <= 1024 * 1024) return asDataUrl(optimized);
    }
    throw Error('Ảnh quá nhiều chi tiết, chưa tối ưu được. Hãy dùng ảnh QR chụp gần hơn hoặc nhập STK.');
  } finally { URL.revokeObjectURL(url); }
}
$('#payoutList').addEventListener('change', async event => {
  const input = event.target;
  if (input.name !== 'qrFile') return;
  const form = input.closest('.payout-form');
  const preview = form.querySelector('.payout-qr-preview');
  const previewWrap = form.querySelector('.payout-qr-preview-wrap');
  const note = form.querySelector('.payout-upload-note');
  form.qrImage = null;
  preview.onload = preview.onerror = null;
  previewWrap.hidden = true;
  preview.removeAttribute('src');
  const file = input.files[0];
  if (!file) { note.textContent = ''; return; }
  form.querySelector('.payout-submit-status')?.setAttribute('hidden','');
  note.textContent = file.size > 1024 * 1024 ? 'Đang tối ưu ảnh QR, bạn chờ một chút nhé…' : 'Đang đọc ảnh QR…';
  try {
    const data = await optimizeQrUpload(file);
    if (input.files[0] !== file) return;
    preview.onload = () => { if (input.files[0] === file) { form.qrImage = data; previewWrap.hidden = false; note.textContent = file.size > 1024 * 1024 ? 'Đã tối ưu ảnh. Kiểm tra QR vẫn rõ nét rồi bấm gửi nhé.' : 'Kiểm tra đúng QR nhận tiền của bạn trước khi gửi nhé.'; } };
    preview.onerror = () => { if (input.files[0] === file) { form.qrImage = null; input.value = ''; note.textContent = 'Ảnh không hợp lệ. Bạn chọn ảnh QR khác nhé.'; payoutFeedback(form,note.textContent); } };
    preview.src = data;
  } catch (error) {
    if (input.files[0] !== file) return;
    note.textContent = error.message;
    payoutFeedback(form,error.message);
    toast(error.message);
    input.value = '';
  }
});
function matchingBanks(query) {
  const key = value => normalizeAccountHolder(value || '').replace(/[^A-Z0-9]/g,'');
  const text = key(query);
  return bankCatalog.filter(bank => [bank.shortName,bank.code,bank.name,bank.bin].some(value => key(value).includes(text)))
    .sort((a,b) => Number(key(b.shortName) === text || key(b.code) === text) - Number(key(a.shortName) === text || key(a.code) === text));
}
function hideBankSuggestions() {
  const list = $('#bankSuggestions');
  if (list) list.hidden = true;
  const input = $('#payoutList input[name="bank"]');
  input?.setAttribute('aria-expanded','false');
  input?.removeAttribute('aria-activedescendant');
}
function showBankSuggestions(input) {
  const list = $('#bankSuggestions');
  if (!list) return;
  const matches = matchingBanks(input.value);
  list.innerHTML = matches.map(bank => `<button type="button" role="option" aria-selected="false" tabindex="-1" id="bank-option-${escapeHTML(bank.bin)}" data-bank-choice="${escapeHTML(bank.bin)}"><b>${escapeHTML(bank.shortName || bank.code)}</b><small>${escapeHTML(bank.name)}</small></button>`).join('');
  list.hidden = !matches.length;
  input.setAttribute('aria-expanded',String(matches.length > 0));
  input.removeAttribute('aria-activedescendant');
}
function chooseBank(bin) {
  const bank = bankCatalog.find(row => String(row.bin) === String(bin));
  const input = $('#payoutList input[name="bank"]');
  if (!bank || !input) return;
  input.value = bank.shortName || bank.code;
  input.focus({preventScroll:true});
  hideBankSuggestions();
}
$('#payoutList').addEventListener('input', event => {
  if (event.target.name === 'bank') showBankSuggestions(event.target);
});
$('#payoutList').addEventListener('focusin', event => {
  if (event.target.name === 'bank') showBankSuggestions(event.target);
});
$('#payoutList').addEventListener('click', event => {
  const option = event.target.closest('[data-bank-choice]');
  if (option) chooseBank(option.dataset.bankChoice);
});
$('#payoutList').addEventListener('focusout', event => {
  if (!event.target.closest('.bank-combobox')?.contains(event.relatedTarget)) hideBankSuggestions();
});
payoutDialog.addEventListener('keydown', event => {
  const input = event.target;
  const list = $('#bankSuggestions');
  if (input.name !== 'bank' || !list || list.hidden) return;
  const options = [...list.querySelectorAll('[data-bank-choice]')];
  const current = options.findIndex(option => option.id === input.getAttribute('aria-activedescendant'));
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); hideBankSuggestions(); }
  else if (event.key === 'Enter') {
    event.preventDefault();
    if (current >= 0) chooseBank(options[current].dataset.bankChoice);
    else if (options.length === 1) chooseBank(options[0].dataset.bankChoice);
    else hideBankSuggestions();
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const next = (current + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
    options.forEach((option,index) => option.setAttribute('aria-selected',String(index === next)));
    input.setAttribute('aria-activedescendant',options[next].id);
    options[next].scrollIntoView({block:'nearest'});
  }
});
function formatAccountHolder(event) {
  const input = event.target;
  if (input.name !== 'holder' || event.isComposing) return;
  const position = input.selectionStart;
  const before = normalizeAccountHolder(input.value.slice(0, position)).length;
  input.value = normalizeAccountHolder(input.value);
  input.setSelectionRange(before, before);
}
$('#payoutList').addEventListener('input', formatAccountHolder);
$('#payoutList').addEventListener('compositionend', formatAccountHolder);
function payoutFeedback(form,message,state = 'error') {
  const node = form.querySelector('.payout-submit-status');
  if (!node) return;
  node.textContent = message;
  node.dataset.state = state;
  node.hidden = false;
  node.scrollIntoView({block:'nearest',behavior:'instant'});
}
$('#payoutList').addEventListener('invalid', event => {
  const form = event.target.closest('.payout-form');
  if (!form) return;
  const messages = {
    bank:'Bạn chưa nhập hoặc chọn ngân hàng nhận tiền.',
    account:'Nhập số tài khoản hợp lệ, gồm 5–30 chữ số.',
    holder:'Nhập tên chủ tài khoản, ít nhất 2 ký tự.',
    qrFile:'Bạn chưa chọn ảnh QR nhận tiền.'
  };
  payoutFeedback(form,messages[event.target.name] || 'Kiểm tra lại thông tin nhận lì xì nhé.');
},true);
$('#payoutList').addEventListener('submit', async event => {
  const form = event.target.closest('.payout-form');
  if (!form) return;
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  if (button.disabled) return;
  const qrMode = form.dataset.method === 'qr';
  if (qrMode && !form.qrImage) { payoutFeedback(form,'Chọn ảnh QR và chờ ảnh hiện ra trước khi gửi nhé.'); return; }
  button.disabled = true;
  const submitLabel = button.innerHTML;
  button.textContent = qrMode ? 'Đang kiểm tra và gửi QR…' : 'Đang gửi thông tin…';
  payoutFeedback(form,qrMode ? 'Đang kiểm tra QR ngân hàng và gửi yêu cầu. Bạn chờ một chút nhé…' : 'Đang gửi thông tin nhận lì xì…','loading');
  form.querySelectorAll('[data-payout-method]').forEach(node => { node.disabled = true; });
  try {
    const data = qrMode ? {image:form.qrImage} : Object.fromEntries(new FormData(form));
    if (!qrMode) data.holder = normalizeAccountHolder(data.holder).trim();
    await api('/api/payouts/' + form.dataset.id + (qrMode ? '/qr' : ''), {method:'POST', body:JSON.stringify(data),signal:AbortSignal.timeout(35000)});
    payoutFeedback(form,'Đã gửi thông tin thành công! Bạn chờ một chút để lộc về nhé.','success');
    await showPayouts({onlyIfOpen:true,submitted:true});
    toast('Đã gửi thông tin. Bạn chờ một chút xíu để lộc về nhé!');
  } catch (error) {
    const message = ['TimeoutError','AbortError'].includes(error.name)
      ? 'Máy chủ trả lời chậm. Hãy đóng và mở lại để kiểm tra yêu cầu đã được lưu chưa trước khi gửi lại.'
      : error instanceof TypeError ? 'Kết nối bị gián đoạn. Kiểm tra mạng rồi mở lại để xem yêu cầu đã được lưu chưa.' : error.message;
    payoutFeedback(form,message);
    button.innerHTML = submitLabel;
    button.disabled = false;
    form.querySelectorAll('[data-payout-method]').forEach(node => { node.disabled = false; });
  }
});

init().catch((error) => {
  console.error(error);
  toast(error.message || "Không thể tải trang");
});

// Local diagnostics only. No metrics or user data are transmitted.
if (new URLSearchParams(location.search).get('perf') === '1' &&
    window.PerformanceObserver?.supportedEntryTypes?.includes('largest-contentful-paint')) {
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      const resource = entry.url && performance.getEntriesByName(entry.url).at(-1);
      console.info('LCP (ms)', Math.round(entry.startTime), entry.element, {
        image: entry.url || null,
        requestStart: resource?.startTime,
        responseEnd: resource?.responseEnd,
        renderDelay: resource ? entry.startTime - resource.responseEnd : null,
      });
    }
  }).observe({type:'largest-contentful-paint', buffered:true});
}
