import { type WorkbenchAction } from './workbenchState';

/** What an action means for the profile stored in browser storage. */
export type ProfilePersistence = 'persist' | 'skip' | 'clear';

/**
 * Exhaustive compile-time map: adding a `WorkbenchAction` without classifying it here is a type
 * error. `skip` marks navigation, view toggles and transient UI state that must not mark the
 * profile as changed (so a fresh mount or Reset is never written back to storage).
 */
export const PROFILE_PERSISTENCE_BY_ACTION: Readonly<
  Record<WorkbenchAction['type'], ProfilePersistence>
> = {
  OPEN_LANDING: 'skip',
  SELECT_STAGE: 'skip',
  SET_OBSERVATION_INPUT_MODE: 'skip',
  IMPORT_RAW_TEXT: 'persist',
  UPDATE_IMPORT_MAPPING: 'persist',
  SELECT_IMPORT_SUBJECT_ID: 'persist',
  DISMISS_IMPORT: 'skip',
  SELECT_PRESET: 'persist',
  SET_BLQ_POLICY: 'persist',
  SET_TRAPEZOIDAL_RULE: 'persist',
  SET_NCA_INTERVAL_INDEX: 'skip',
  TOGGLE_NCA_STEADY_STATE_CONFIRMATION: 'skip',
  SET_WEIGHTING_SCHEME: 'persist',
  SET_LAG_TIME_MODE: 'persist',
  SET_MODEL_OVERRIDE: 'skip',
  SET_ROUTE_OVERRIDE: 'persist',
  SET_INFUSION_DURATION_INPUT: 'persist',
  RESET_INFUSION_DURATION: 'persist',
  SET_BIOAVAILABILITY_INPUT: 'persist',
  RESET_BIOAVAILABILITY: 'persist',
  TOGGLE_FLIP_FLOP_MODE: 'skip',
  TOGGLE_FEATHERING_OVERLAY: 'skip',
  SET_SUBJECT_ID: 'persist',
  SET_DOSE_INPUT: 'persist',
  SET_DOSING_MODE: 'persist',
  SET_STEADY_STATE_INTERVAL_INPUT: 'persist',
  UPDATE_QUICK_REPEAT_DRAFT: 'skip',
  APPLY_QUICK_REPEAT_SCHEDULE: 'persist',
  UPDATE_DOSING_DRAFT: 'persist',
  ADD_DOSING_EVENT: 'persist',
  DELETE_DOSING_EVENT: 'persist',
  SORT_DOSING_EVENTS: 'persist',
  SET_BODY_WEIGHT_INPUT: 'persist',
  UPDATE_UNITS: 'persist',
  UPDATE_DRAFT: 'persist',
  ADD_OBSERVATION: 'persist',
  DELETE_OBSERVATION: 'persist',
  SORT_OBSERVATIONS: 'persist',
  TOGGLE_OBSERVATION_EXCLUSION: 'persist',
  TOGGLE_OBSERVATION_TERMINAL_PHASE: 'persist',
  RESET_TERMINAL_PHASE: 'persist',
  REINCLUDE_ALL_EXCLUDED: 'persist',
  CLINICAL_DOSING: 'skip',
  RESTORE_SNAPSHOT: 'persist',
  SET_PRINT_REPORT_OPEN: 'skip',
  TOGGLE_PRINT_REPORT: 'skip',
  SET_SNAPSHOT_FEEDBACK: 'skip',
  RESET_PROFILE: 'clear',
};

export function selectProfilePersistence(action: WorkbenchAction): ProfilePersistence {
  return PROFILE_PERSISTENCE_BY_ACTION[action.type];
}
