export const DANCE_STYLES = [
  'Salsa',
  'Bachata',
  'Hip-Hop',
  'Breaking',
  'Swing',
  'House',
  'Contemporary',
  'Freestyle',
  'Other',
];

export const MAX_DANCE_STYLES = 3;
export const MAX_SPOT_NOTE_LENGTH = 120;

export const SKILL_LEVELS = [
  { value: 'all', label: 'All Levels' },
  { value: 'beginner', label: 'Beginner' },
  { value: 'intermediate', label: 'Intermediate' },
  { value: 'advanced', label: 'Advanced' },
];

export function getSkillLevelLabel(value) {
  return SKILL_LEVELS.find((level) => level.value === value)?.label || 'All Levels';
}
