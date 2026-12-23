export function trialAdmissionsPaused() {
  return process.env.TRYCOVE_TRIAL_ADMISSIONS_PAUSED === '1';
}
