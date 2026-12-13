/** Stage-3 decision switch of the "honest network battle" rollout.
 * true  — standings (player registry, online mode), battle history status and the
 *         paid review read ONLY server-confirmed verdicts (D1 battle_verdicts);
 *         the host's room result is a preliminary claim shown on the end screen.
 * false — measurement only: verdicts are still computed, compared and reported
 *         to the owner, but standings keep the previous host-claim sources.
 * Turn off if the owner report shows a noticeable disputed share (ТЗ, этап 3). */
export const CONFIRMED_BATTLE_VERDICTS_ONLY=true;
