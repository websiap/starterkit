import { plainObject } from '@/features/common/contract'

// Shared by client and server: no React, Hono, or database imports.

/** A face descriptor is 128 numbers computed in the browser from one face. It is not an image and cannot be turned back into one. */
export const FACE_DESCRIPTOR_LENGTH = 128

/**
 * Two descriptors of the same person are closer than this (Euclidean distance). 0.55 is what the taskora app used, a little
 * stricter than face-api's own 0.6 default: fewer false matches, at the price of the odd retry in poor light.
 */
export const FACE_MATCH_THRESHOLD = 0.55

/** Enrollment takes several descriptors; they must agree with each other at least this well, or the capture was poor. */
export const ENROLL_SAMPLE_SPREAD = 0.35

/** 128 finite numbers of a sane size (real descriptors stay well inside ±1), or null. */
export function parseDescriptor(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length !== FACE_DESCRIPTOR_LENGTH) return null
  return value.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 2) ? value as number[] : null
}

export function faceDistance(a: readonly number[], b: readonly number[]): number {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += (a[i]! - b[i]!) ** 2
  return Math.sqrt(sum)
}

/** The body of the enrollment request. */
export function parseEnrollment(value: unknown): number[] | null {
  return parseDescriptor(plainObject(value)?.descriptor)
}
