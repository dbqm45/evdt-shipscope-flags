import { attentionItems, byAttention, isReviewOverdue, lifecycleStage, type AttentionItem } from "./businessLogic";
import type { AuditLogEntry, Flag, Service } from "../types";

const DAY = 24 * 60 * 60 * 1000;

/** The numbers under the Flags title: every flag, the ones on in prod, the ones to clean up. */
export function flagsSummary(flags: Flag[], staleThresholdDays: number): { active: number; onInProd: number; toCleanUp: number } {
  return {
    active: flags.length,
    onInProd: flags.filter((f) => f.environments.prod.enabled).length,
    toCleanUp: flags.filter((f) => lifecycleStage(f, staleThresholdDays) === "cleanup").length,
  };
}

/** The one thing to look at first (the attention ranking's first flag and its heaviest item), or null when nothing needs attention. */
export function topAttention(
  flags: Flag[],
  services: Service[],
  staleThresholdDays: number,
  now = Date.now(),
): { flag: Flag; item: AttentionItem; others: number } | null {
  const ranked = byAttention(flags, services, staleThresholdDays, now).filter((f) => attentionItems(f, services, staleThresholdDays, now).length > 0);
  const flag = ranked[0];
  if (!flag) return null;
  return { flag, item: attentionItems(flag, services, staleThresholdDays, now)[0], others: ranked.length - 1 };
}

/** Services that have read their flags at least once, and the latest of those reads. */
export function consumers(services: Service[]): { count: number; lastCheckInAt: string | null } {
  const reads = services.map((s) => s.lastCheckInAt).filter((t): t is string => !!t);
  const lastCheckInAt = reads.reduce<string | null>((latest, t) => (latest === null || t > latest ? t : latest), null);
  return { count: reads.length, lastCheckInAt };
}

/** Flags whose review date has passed, and how many days the oldest of them is overdue. */
export function pastReview(flags: Flag[], now = Date.now()): { count: number; oldestDays: number } {
  const overdue = flags.filter((f) => isReviewOverdue(f, now));
  const oldestDays = overdue.reduce((max, f) => Math.max(max, Math.floor((now - new Date(f.reviewBy!).getTime()) / DAY)), 0);
  return { count: overdue.length, oldestDays };
}

/**
 * Changes recorded today (local day), from the newest entries the dashboard holds; a refused promotion is not a change.
 * When every entry held is from today and there may be more (`limit` reached), the count is a lower bound.
 */
export function changesToday(entries: AuditLogEntry[], limit: number, now = new Date()): { count: number; atLeast: boolean } {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const today = entries.filter((e) => new Date(e.timestamp).getTime() >= start);
  return { count: today.filter((e) => e.action !== "promotion-blocked").length, atLeast: entries.length >= limit && today.length === entries.length };
}

/** "40 s ago", "5 min ago", "3 h ago", "2 days ago". */
export function timeAgo(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  const days = Math.floor(seconds / 86400);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

/** English plural for the counts on this screen. */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
