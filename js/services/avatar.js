// Profile photos (v3.2). Kept in the private "avatars" bucket, in a folder
// named after the user (the bucket's rules let nobody else in). A photo is
// shown through a signed link that lasts a week; the link is kept on this
// device so every page can show the photo on its first frame.

import { supabase } from '../supabaseClient.js?v=__ASSET_VERSION__';

const BUCKET = 'avatars';
const LINK_SECONDS = 7 * 24 * 60 * 60;
const SIZE = 256;
const cacheKey = (userId) => `rr-avatar-${userId}`;

function readCache(userId) {
  try {
    return JSON.parse(window.localStorage.getItem(cacheKey(userId)));
  } catch {
    return null;
  }
}

function writeCache(userId, value) {
  try {
    if (value) window.localStorage.setItem(cacheKey(userId), JSON.stringify(value));
    else window.localStorage.removeItem(cacheKey(userId));
  } catch {
    /* storage blocked: the photo is fetched again next time */
  }
}

// The link kept on this device, if it still has a day to run.
export function cachedAvatarUrl(userId) {
  const cached = readCache(userId);
  return cached && cached.expires > Date.now() + 24 * 60 * 60 * 1000 ? cached.url : null;
}

// A link for the photo at path (null when there is none).
export async function avatarUrl(userId, path) {
  if (!path) {
    writeCache(userId, null);
    return null;
  }
  const cached = readCache(userId);
  if (cached && cached.path === path && cached.expires > Date.now() + 24 * 60 * 60 * 1000) return cached.url;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, LINK_SECONDS);
  if (error) throw error;
  writeCache(userId, { path, url: data.signedUrl, expires: Date.now() + LINK_SECONDS * 1000 });
  return data.signedUrl;
}

// A picked file → a square 256 × 256 photo from its middle, as WebP (or
// JPEG where the browser can't make WebP). Drawing it again also leaves the
// camera's EXIF data (place, device) behind.
export async function squarePhoto(file) {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  bitmap.close?.();
  const toBlob = (type) => new Promise((resolve) => canvas.toBlob(resolve, type, 0.86));
  let blob = await toBlob('image/webp');
  if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg');
  return blob;
}

// Uploads a photo made by squarePhoto under a new name; returns its path.
export async function uploadAvatar(userId, blob) {
  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false });
  if (error) throw error;
  return path;
}

// Removes photo files; quietly, since a leftover file is harmless.
export async function removeAvatarFiles(paths) {
  const list = paths.filter(Boolean);
  if (!list.length) return;
  const { error } = await supabase.storage.from(BUCKET).remove(list);
  if (error) console.warn(error);
}

// Every file in the user's folder (for deleting the account).
export async function removeAllAvatarFiles(userId) {
  const { data, error } = await supabase.storage.from(BUCKET).list(userId, { limit: 100 });
  if (error) {
    console.warn(error);
    return;
  }
  await removeAvatarFiles((data || []).map((f) => `${userId}/${f.name}`));
  writeCache(userId, null);
}

export function forgetAvatar(userId) {
  writeCache(userId, null);
}
