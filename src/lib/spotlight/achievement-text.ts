/**
 * A rep's achievement as the Spotlight page prints it, on the figure and in the refusal sentence alike.
 *
 * Never rounded up onto the line it is under: 89.97% beside "available at 90% and above" prints 89.9%,
 * because it IS under it. No import, so the page can use it as well as the server.
 */
export function spotlightAchievementText(achievement: number, threshold: number): string {
  const rounded = Number(achievement.toFixed(1));
  return `${(achievement < threshold ? Math.min(rounded, threshold - 0.1) : rounded).toFixed(1)}%`;
}
