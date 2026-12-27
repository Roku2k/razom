# 005 — Profile photos are stored in our own database

**Date:** 2026-12
**Status:** decided
**Spec:** /specs/02-profile.md

## Problem
Every user needs a photo, and only members of the same breakfast may see it (FR-02.5). The API
draft allowed 10 MB and HEIC (iPhone) files, but Vercel refuses requests above 4.5 MB by default,
and the image library `sharp` cannot open HEIC.

## Options considered
- **File storage (Vercel Blob, S3):** made for files, but one more account, key and place where
  personal data lives, and access rules have to be built around it.
- **A table in our own database:** no new account; the photo is deleted together with the user, and
  every request goes through our own access check.

## Decision
- One `photos` table with one small JPEG per user.
- The browser shrinks the photo before sending it. The server accepts JPG, PNG and WebP up to 4 MB
  and always makes its own copy of at most 1080 px, without hidden data.

## Why
- A photo of this size is roughly 100–300 KB. Even 1,000 users need less than 0.3 GB.
- An iPhone can open its own HEIC photos in the browser, so people can still choose them.

## Consequences
- Revisit this when the photos pass about 0.3 GB, because the free database plan is small.
- The database backup contains photos.
