const API_URL = "http://127.0.0.1:3030/api";

let library = {
  tracks: [],
  artists: [],
  albums: [],
  totals: { tracks: 0, artists: 0, albums: 0 },
};

const $ = (selector) => document.querySelector(selector);

const elements = {
  serverStatus: $("#server-status"),
  statusDot: $(".status-dot"),
  totalTracks: $("#total-tracks"),
  totalArtists: $("#total-artists"),
  totalAlbums: $("#total-albums"),
  recentTracks: $("#recent-tracks"),
  allTracks: $("#all-tracks"),
  artistGrid: $("#artist-grid"),
  albumGrid: $("#album-grid"),
  trackSearch: $("#track-search"),
  refreshButton: $("#refresh-button"),
  uploadModal: $("#upload-modal"),
  uploadForm: $("#upload-form"),
  openUpload: $("#open-upload"),
  closeUpload: $("#close-upload"),
  toast: $("#toast"),
  formError: $("#form-error"),
  submitUpload: $("#submit-upload"),
};

let toastTimer;

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  })[character]);
}

function showToast(message, type = "success") {
  elements.toast.textContent = message;
  elements.toast.className = `toast show ${type}`;

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    elements.toast.className = "toast";
  }, 3000);
}

function setServerStatus(connected) {
  elements.serverStatus.textContent = connected
    ? "Connected"
    : "Disconnected";

  elements.statusDot?.classList.toggle("online", connected);
  elements.statusDot?.classList.toggle("offline", !connected);
}

async function apiRequest(path, options = {}) {
  const response = await fetch(`${API_URL}${path}`, options);

  let result;

  try {
    result = await response.json();
  } catch {
    throw new Error("Server mengirim respons yang tidak valid.");
  }

  if (!response.ok || result.success === false) {
    throw new Error(result.error || "Permintaan gagal.");
  }

  return result;
}

function getArtistName(artistId) {
  return library.artists.find((artist) => artist.id === artistId)?.name || "";
}

function getAlbumCover(albumName, artistName = "") {
  const album = library.albums.find((item) =>
    item.title === albumName &&
    (!artistName || item.artist === artistName)
  );

  return album?.cover || "";
}

function getTrackCover(track) {
  return (
    track.cover ||
    getAlbumCover(track.album, track.artist) ||
    getAlbumCover(track.album) ||
    ""
  );
}

function getArtistImage(artist) {
  return artist.image || "";
}

function renderStats() {
  elements.totalTracks.textContent = library.tracks.length;
  elements.totalArtists.textContent = library.artists.length;
  elements.totalAlbums.textContent = library.albums.length;
}

function trackMarkup(track) {
  const cover = getTrackCover(track);

  return `
    <article class="track-row">
      <div class="track-cover">
        ${
          cover
            ? `<img src="${escapeHTML(cover)}" alt="" loading="lazy">`
            : `<span>♫</span>`
        }
      </div>

      <div class="track-info">
        <strong>${escapeHTML(track.title)}</strong>
        <small>
          ${escapeHTML(track.artist || "Unknown artist")}
          ${track.album ? ` · ${escapeHTML(track.album)}` : ""}
        </small>
      </div>

      <div class="item-actions">
        <button
          class="action-button"
          data-action="edit-track"
          data-id="${escapeHTML(track.id)}"
          title="Edit track"
        >Edit</button>

        <button
          class="action-button danger"
          data-action="delete-track"
          data-id="${escapeHTML(track.id)}"
          title="Delete track"
        >Hapus</button>
      </div>
    </article>
  `;
}

function renderTracks() {
  const keyword = elements.trackSearch.value.trim().toLowerCase();

  const filtered = library.tracks.filter((track) =>
    `${track.title} ${track.artist} ${track.album}`
      .toLowerCase()
      .includes(keyword)
  );

  elements.allTracks.innerHTML = filtered.length
    ? filtered.map(trackMarkup).join("")
    : `<div class="empty-state">Tidak ada lagu ditemukan.</div>`;

  const recent = [...library.tracks].slice(-5).reverse();

  elements.recentTracks.innerHTML = recent.length
    ? recent.map(trackMarkup).join("")
    : `<div class="empty-state">Belum ada lagu.</div>`;
}

function renderArtists() {
  elements.artistGrid.innerHTML = library.artists.length
    ? library.artists.map((artist) => {
        const count = library.tracks.filter((track) =>
          (track.artistIds || []).includes(artist.id) ||
          track.artist === artist.name
        ).length;

        const image = getArtistImage(artist);

        return `
          <article class="artist-card">
            <div class="artist-image">
              ${
                image
                  ? `<img src="${escapeHTML(image)}" alt="${escapeHTML(artist.name)}" loading="lazy">`
                  : `<span>♙</span>`
              }
            </div>

            <div class="artist-info">
              <strong>${escapeHTML(artist.name)}</strong>
              <small>${count} lagu</small>
              <p>${escapeHTML(artist.bio || "Belum ada bio.")}</p>
            </div>

            <div class="item-actions">
              <button class="action-button" data-action="edit-artist" data-id="${escapeHTML(artist.id)}">Edit</button>
              <button class="action-button danger" data-action="delete-artist" data-id="${escapeHTML(artist.id)}">Hapus</button>
            </div>
          </article>
        `;
      }).join("")
    : `<div class="empty-state">Belum ada artis.</div>`;
}

function renderAlbums() {
  elements.albumGrid.innerHTML = library.albums.length
    ? library.albums.map((album) => {
        const count = library.tracks.filter((track) =>
          track.album === album.title &&
          (!album.artist || track.artist === album.artist)
        ).length;

        return `
          <article class="album-card">
            <div class="album-image">
              ${
                album.cover
                  ? `<img src="${escapeHTML(album.cover)}" alt="${escapeHTML(album.title)}" loading="lazy">`
                  : `<span>▣</span>`
              }
            </div>

            <div class="album-info">
              <strong>${escapeHTML(album.title)}</strong>
              <small>${escapeHTML(album.artist || "Unknown artist")}</small>
              <small>${count} lagu</small>
              <p>${escapeHTML(album.bio || "Belum ada deskripsi.")}</p>
            </div>

            <div class="item-actions">
              <button class="action-button" data-action="edit-album" data-id="${escapeHTML(album.id)}">Edit</button>
              <button class="action-button danger" data-action="delete-album" data-id="${escapeHTML(album.id)}">Hapus</button>
            </div>
          </article>
        `;
      }).join("")
    : `<div class="empty-state">Belum ada album.</div>`;
}

function renderArtistOptions(selectedId = "") {
  const select = $("#artist-select");

  select.innerHTML = `
    <option value="">Pilih artis</option>
    ${library.artists.map((artist) => `
      <option value="${escapeHTML(artist.id)}" ${artist.id === selectedId ? "selected" : ""}>
        ${escapeHTML(artist.name)}
      </option>
    `).join("")}
  `;
}

function renderAlbumOptions(selectedId = "") {
  const select = $("#album-select");

  select.innerHTML = `
    <option value="">Pilih album</option>
    ${library.albums.map((album) => `
      <option value="${escapeHTML(album.id)}" ${album.id === selectedId ? "selected" : ""}>
        ${escapeHTML(album.title)} — ${escapeHTML(album.artist || "Unknown artist")}
      </option>
    `).join("")}
  `;
}

async function loadLibrary() {
  try {
    const result = await apiRequest("/library");

    library = {
      tracks: result.tracks || [],
      artists: result.artists || [],
      albums: result.albums || [],
      totals: result.totals || {},
    };

    renderStats();
    renderTracks();
    renderArtists();
    renderAlbums();
    renderArtistOptions();
    renderAlbumOptions();

    setServerStatus(true);
  } catch (error) {
    setServerStatus(false);
    showToast(error.message, "error");
  }
}

function openUploadModal() {
  elements.uploadForm.reset();
  elements.formError.classList.add("hidden");

  $("#new-artist-fields").classList.add("hidden");
  $("#new-album-fields").classList.add("hidden");

  renderArtistOptions();
  renderAlbumOptions();

  elements.uploadModal.classList.add("active");
}

function closeUploadModal() {
  elements.uploadModal.classList.remove("active");
}

function updateConditionalFields() {
  $("#new-artist-fields").classList.toggle(
    "hidden",
    !$("#new-artist").checked
  );

  $("#new-album-fields").classList.toggle(
    "hidden",
    !$("#new-album").checked
  );

  $("#artist-select").disabled = $("#new-artist").checked;
  $("#album-select").disabled = $("#new-album").checked;
}

async function uploadTrack(event) {
  event.preventDefault();

  elements.formError.classList.add("hidden");

  const formData = new FormData();

  formData.append("title", $("#track-title").value.trim());
  formData.append("artistId", $("#artist-select").value);
  formData.append("albumId", $("#album-select").value);
  formData.append("newArtist", $("#new-artist").checked ? "true" : "false");
  formData.append("artistName", $("#artist-name").value.trim());
  formData.append("artistBio", $("#artist-bio").value.trim());
  formData.append("newAlbum", $("#new-album").checked ? "true" : "false");
  formData.append("albumTitle", $("#album-title").value.trim());

  const music = $("#music-file").files[0];
  const artistImage = $("#artist-image").files[0];
  const albumCover = $("#album-cover").files[0];

  if (!music) {
    elements.formError.textContent = "Pilih file MP3 terlebih dahulu.";
    elements.formError.classList.remove("hidden");
    return;
  }

  formData.append("music", music);

  if (artistImage) formData.append("artistImage", artistImage);
  if (albumCover) formData.append("albumCover", albumCover);

  setSubmitLoading(true, "Mengupload...");

  try {
    await apiRequest("/upload", {
      method: "POST",
      body: formData,
    });

    closeUploadModal();
    await loadLibrary();
    showToast("Lagu berhasil ditambahkan.");
  } catch (error) {
    elements.formError.textContent = error.message;
    elements.formError.classList.remove("hidden");
  } finally {
    setSubmitLoading(false, "Upload track");
  }
}

function setSubmitLoading(loading, label) {
  elements.submitUpload.disabled = loading;
  elements.submitUpload.textContent = label;
}

function openEditModal(title, description, body) {
  let modal = $("#management-modal");

  if (!modal) {
    modal = document.createElement("div");
    modal.id = "management-modal";
    modal.className = "modal-backdrop";
    document.body.appendChild(modal);
  }

  modal.innerHTML = `
    <div class="modal">
      <div class="modal-header">
        <div>
          <span class="eyebrow">LIBRARY MANAGEMENT</span>
          <h2>${escapeHTML(title)}</h2>
          <p>${escapeHTML(description)}</p>
        </div>
        <button class="close-button" type="button" data-close-modal>×</button>
      </div>

      <form id="management-form">
        ${body}
        <div class="form-error hidden" id="management-error"></div>
        <button class="primary-button submit-button" type="submit" id="management-submit">
          Simpan perubahan
        </button>
      </form>
    </div>
  `;

  modal.classList.add("active");

  modal.querySelector("[data-close-modal]").addEventListener("click", closeEditModal);
  modal.addEventListener("click", (event) => {
    if (event.target === modal) closeEditModal();
  }, { once: true });

  return modal;
}

function closeEditModal() {
  $("#management-modal")?.classList.remove("active");
}

function formGroup(label, input) {
  return `
    <div class="form-group">
      <label>${escapeHTML(label)}</label>
      ${input}
    </div>
  `;
}

function artistSelectMarkup(selectedId) {
  return `
    <select name="artistId" required>
      ${library.artists.map((artist) => `
        <option value="${escapeHTML(artist.id)}" ${artist.id === selectedId ? "selected" : ""}>
          ${escapeHTML(artist.name)}
        </option>
      `).join("")}
    </select>
  `;
}

function albumSelectMarkup(selectedAlbum) {
  const selected = library.albums.find((album) =>
    album.title === selectedAlbum
  );

  return `
    <select name="albumId">
      <option value="">Tanpa album</option>
      ${library.albums.map((album) => `
        <option value="${escapeHTML(album.id)}" ${album.id === selected?.id ? "selected" : ""}>
          ${escapeHTML(album.title)} — ${escapeHTML(album.artist || "")}
        </option>
      `).join("")}
    </select>
  `;
}

async function submitManagementForm(modal, path, method = "PUT") {
  const form = modal.querySelector("#management-form");
  const button = modal.querySelector("#management-submit");
  const errorBox = modal.querySelector("#management-error");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const formData = new FormData(form);

    button.disabled = true;
    button.textContent = "Menyimpan...";
    errorBox.classList.add("hidden");

    try {
      await apiRequest(path, {
        method,
        body: formData,
      });

      closeEditModal();
      await loadLibrary();
      showToast("Perubahan berhasil disimpan.");
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.classList.remove("hidden");
    } finally {
      button.disabled = false;
      button.textContent = "Simpan perubahan";
    }
  }, { once: true });
}

function editTrack(id) {
  const track = library.tracks.find((item) => item.id === id);
  if (!track) return;

  const modal = openEditModal(
    "Edit track",
    "Ubah informasi lagu atau ganti file MP3.",
    `
      ${formGroup("Judul lagu", `<input name="title" value="${escapeHTML(track.title)}" required>`)}
      ${formGroup("Artis", artistSelectMarkup(track.artistIds?.[0] || library.artists.find((a) => a.name === track.artist)?.id || ""))}
      ${formGroup("Album", albumSelectMarkup(track.album || ""))}
      ${formGroup("Ganti file MP3 (opsional)", `<input name="music" type="file" accept=".mp3,audio/mpeg">`)}
      <small class="field-hint">Kosongkan file MP3 jika tidak ingin menggantinya.</small>
    `
  );

  submitManagementForm(modal, `/tracks/${encodeURIComponent(id)}`);
}

function editArtist(id) {
  const artist = library.artists.find((item) => item.id === id);
  if (!artist) return;

  const modal = openEditModal(
    "Edit artist",
    "Perbarui nama, bio, atau foto artis.",
    `
      ${formGroup("Nama artis", `<input name="name" value="${escapeHTML(artist.name)}" required>`)}
      ${formGroup("Bio artis", `<textarea name="bio" rows="4">${escapeHTML(artist.bio || "")}</textarea>`)}
      ${formGroup("Ganti foto artis (opsional)", `<input name="image" type="file" accept="image/jpeg,image/png,image/webp">`)}
      <small class="field-hint">ID artis tidak akan berubah.</small>
    `
  );

  submitManagementForm(modal, `/artists/${encodeURIComponent(id)}`);
}

function editAlbum(id) {
  const album = library.albums.find((item) => item.id === id);
  if (!album) return;

  const artistId = library.artists.find((artist) =>
    artist.name === album.artist
  )?.id || "";

  const modal = openEditModal(
    "Edit album",
    "Perbarui judul, artis, deskripsi, atau cover album.",
    `
      ${formGroup("Nama album", `<input name="title" value="${escapeHTML(album.title)}" required>`)}
      ${formGroup("Artis", artistSelectMarkup(artistId))}
      ${formGroup("Bio / deskripsi album", `<textarea name="bio" rows="4">${escapeHTML(album.bio || "")}</textarea>`)}
      ${formGroup("Ganti cover album (opsional)", `<input name="cover" type="file" accept="image/jpeg,image/png,image/webp">`)}
      <small class="field-hint">ID album tidak akan berubah.</small>
    `
  );

  submitManagementForm(modal, `/albums/${encodeURIComponent(id)}`);
}

async function deleteItem(type, id, name) {
  const confirmed = window.confirm(
    `Yakin ingin menghapus ${name}?\n\nTindakan ini akan mengubah data JSON di music-storage.`
  );

  if (!confirmed) return;

  try {
    await apiRequest(`/${type}/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });

    await loadLibrary();
    showToast(`${name} berhasil dihapus.`);
  } catch (error) {
    showToast(error.message, "error");
  }
}

function switchView(view) {
  document.querySelectorAll(".view").forEach((section) => {
    section.classList.toggle("active", section.id === `view-${view}`);
  });

  document.querySelectorAll(".nav-item").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === view);
  });

  const title = view.charAt(0).toUpperCase() + view.slice(1);

  $("#page-title").textContent = title;
  $("#breadcrumb-current").textContent = title;
}

document.addEventListener("click", (event) => {
  const nav = event.target.closest("[data-view]");
  if (nav) switchView(nav.dataset.view);

  const go = event.target.closest("[data-go]");
  if (go) switchView(go.dataset.go);

  const action = event.target.closest("[data-action]");
  if (!action) return;

  const { action: type, id } = action.dataset;

  if (type === "edit-track") editTrack(id);
  if (type === "edit-artist") editArtist(id);
  if (type === "edit-album") editAlbum(id);

  if (type === "delete-track") {
    const track = library.tracks.find((item) => item.id === id);
    if (track) deleteItem("tracks", id, `lagu "${track.title}"`);
  }

  if (type === "delete-artist") {
    const artist = library.artists.find((item) => item.id === id);
    if (artist) deleteItem("artists", id, `artis "${artist.name}"`);
  }

  if (type === "delete-album") {
    const album = library.albums.find((item) => item.id === id);
    if (album) deleteItem("albums", id, `album "${album.title}"`);
  }
});

elements.openUpload.addEventListener("click", openUploadModal);
elements.closeUpload.addEventListener("click", closeUploadModal);
elements.uploadForm.addEventListener("submit", uploadTrack);
elements.trackSearch.addEventListener("input", renderTracks);
elements.refreshButton.addEventListener("click", loadLibrary);

$("#new-artist").addEventListener("change", updateConditionalFields);
$("#new-album").addEventListener("change", updateConditionalFields);

elements.uploadModal.addEventListener("click", (event) => {
  if (event.target === elements.uploadModal) closeUploadModal();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeUploadModal();
    closeEditModal();
  }
});

loadLibrary();