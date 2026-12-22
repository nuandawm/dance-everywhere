export const SAFETY_STORAGE_KEY = 'danceeverywhere_safety_blocks';

const EMPTY_BLOCKS = {
  blockedSessionIds: [],
  blockedSenderIds: [],
};

function sanitizeStringArray(arr) {
  if (!Array.isArray(arr)) return [];
  return Array.from(new Set(arr.filter((item) => typeof item === 'string' && item.trim().length > 0)));
}

export function loadBlockedItems() {
  try {
    const raw = window.localStorage.getItem(SAFETY_STORAGE_KEY);
    if (!raw) return { ...EMPTY_BLOCKS };
    const parsed = JSON.parse(raw);
    return {
      blockedSessionIds: sanitizeStringArray(parsed?.blockedSessionIds),
      blockedSenderIds: sanitizeStringArray(parsed?.blockedSenderIds),
    };
  } catch {
    return { ...EMPTY_BLOCKS };
  }
}

export function saveBlockedItems(blocks) {
  const clean = {
    blockedSessionIds: sanitizeStringArray(blocks?.blockedSessionIds),
    blockedSenderIds: sanitizeStringArray(blocks?.blockedSenderIds),
  };
  try {
    if (clean.blockedSessionIds.length === 0 && clean.blockedSenderIds.length === 0) {
      window.localStorage.removeItem(SAFETY_STORAGE_KEY);
    } else {
      window.localStorage.setItem(SAFETY_STORAGE_KEY, JSON.stringify(clean));
    }
  } catch {
    // Ignore restricted storage environments
  }
  return clean;
}

export function clearBlockedItems() {
  try {
    window.localStorage.removeItem(SAFETY_STORAGE_KEY);
  } catch {
    // Ignore restricted storage environments
  }
  return { ...EMPTY_BLOCKS };
}
