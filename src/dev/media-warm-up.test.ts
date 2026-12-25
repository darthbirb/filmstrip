import { expect, test, vi } from "vitest";

import { inTime } from "./in-time";
import { clip } from "./media";

// Alone in its file: it needs a page that has recorded nothing.
test("a warm-up that fails is stopped and forgotten, and the next clip starts another", async ({
  task,
}) => {
  const starts = vi.spyOn(MediaRecorder.prototype, "start");
  const again = vi.spyOn(console, "warn");
  // The recorder reads the clock as it starts and at each push: the first push comes 30s on.
  vi.spyOn(performance, "now").mockReturnValueOnce(0).mockReturnValueOnce(30_001);
  const waiting = [clip(320, 180, 100), clip(320, 180, 100)];
  await Promise.all(
    waiting.map((one) => expect(one).rejects.toThrow("the encoder wrote no frame in 30 seconds")),
  );
  expect(starts).toHaveBeenCalledTimes(1);
  const failed = starts.mock.contexts[0] as MediaRecorder;
  expect(failed.state).toBe("inactive");
  expect(failed.stream.getTracks().map((track) => track.readyState)).toEqual(["ended"]);

  URL.revokeObjectURL(await inTime(task, "the recorded test clip", clip(320, 180, 100)));
  expect(starts.mock.calls.length - again.mock.calls.length).toBe(3);
});
