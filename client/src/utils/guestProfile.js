export const GUEST_PROFILE_STORAGE_KEY = 'danceeverywhere_guest_profile';
export const MAX_NICKNAME_LENGTH = 24;
export const AVATAR_PRESETS = ['💃', '🕺', '🎧', '🎶', '🔥', '⚡', '🌟', '🪩'];

const EMPTY_PROFILE = { nickname: '', avatar: '' };

function sanitize(profile) {
  if (!profile || typeof profile !== 'object') {
    return { ...EMPTY_PROFILE };
  }
  const nickname = typeof profile.nickname === 'string'
    ? profile.nickname.trim().slice(0, MAX_NICKNAME_LENGTH)
    : '';
  const avatar = typeof profile.avatar === 'string' && AVATAR_PRESETS.includes(profile.avatar)
    ? profile.avatar
    : '';
  return { nickname, avatar };
}

export function loadGuestProfile() {
  try {
    const raw = window.localStorage.getItem(GUEST_PROFILE_STORAGE_KEY);
    if (!raw) return { ...EMPTY_PROFILE };
    return sanitize(JSON.parse(raw));
  } catch {
    return { ...EMPTY_PROFILE };
  }
}

export function saveGuestProfile(profile) {
  const clean = sanitize(profile);
  try {
    if (!clean.nickname && !clean.avatar) {
      window.localStorage.removeItem(GUEST_PROFILE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(GUEST_PROFILE_STORAGE_KEY, JSON.stringify(clean));
    }
  } catch {
    // Ignore restricted storage environments
  }
  return clean;
}

export function clearGuestProfile() {
  try {
    window.localStorage.removeItem(GUEST_PROFILE_STORAGE_KEY);
  } catch {
    // Ignore restricted storage environments
  }
  return { ...EMPTY_PROFILE };
}
