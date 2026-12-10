// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { downloadFile } from "./download";

afterEach(() => vi.useRealTimers());

it("downloads through a temporary link, then frees the data", async () => {
  vi.useFakeTimers();
  const urls = URL as unknown as Record<string, unknown>;
  const create = vi.fn((blob: Blob) => (void blob, "blob:test"));
  const revoke = vi.fn();
  urls.createObjectURL = create;
  urls.revokeObjectURL = revoke;
  const clicks: HTMLAnchorElement[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicks.push(this);
  });

  downloadFile("logo.primo.json", "{}", "application/json");
  expect(clicks).toHaveLength(1);
  expect(clicks[0].download).toBe("logo.primo.json");
  expect(clicks[0].href).toBe("blob:test");
  expect(clicks[0].isConnected).toBe(false);
  expect(await create.mock.calls[0][0].text()).toBe("{}");
  expect(revoke).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(revoke).toHaveBeenCalledWith("blob:test");
});
