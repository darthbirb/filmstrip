import { afterAll, test } from "vitest";
import { commands } from "vitest/browser";

import { PHONE, PHONE_CASE, playsPhoneFootage } from "../../dev/frame-rate";

// The phone footage that measures the runner's decoder more than the pane: run daily and on
// dispatch by perf.yml, outside the gates. DEVELOPMENT.md "Tests".

test.for([PHONE.h264At1080p60, PHONE.h264At2160p30, PHONE.hevcAt1080p60, PHONE.hevcAt2160p30])(
  PHONE_CASE,
  { timeout: 600_000 },
  playsPhoneFootage,
);

afterAll(() => commands.removeFootage());
