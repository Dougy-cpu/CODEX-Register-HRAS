#!/bin/bash
set -e
pnpm install --frozen-lockfile
# Apply versioned database migrations explicitly in the intended environment.
