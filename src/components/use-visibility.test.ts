import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The suite runs in node with no DOM renderer, so useState and useTransition
 * are replaced by the least that keeps their contract for one render: the
 * state is a plain slot, and a transition runs its callback straight away.
 */
const slot: { value?: unknown } = {};
const pending: Promise<unknown>[] = [];

vi.mock("react", () => ({
  useState(initial: unknown) {
    if (!("value" in slot)) slot.value = initial;
    return [slot.value, (next: unknown) => (slot.value = next)];
  },
  useTransition() {
    return [false, (fn: () => Promise<unknown>) => pending.push(fn())];
  },
}));

const { mockUpdate, mockToast } = vi.hoisted(() => ({
  mockUpdate: vi.fn(),
  mockToast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/meditation/actions", () => ({ updateMeditation: mockUpdate }));
vi.mock("sonner", () => ({ toast: mockToast }));

const { useVisibility: render } = await import("./use-visibility");

async function toggleFrom(initial: boolean) {
  render("m1", initial)!.toggle();
  await Promise.all(pending.splice(0));
}

describe("useVisibility", () => {
  beforeEach(() => {
    delete slot.value;
    mockUpdate.mockReset().mockResolvedValue(undefined);
    mockToast.success.mockReset();
    mockToast.error.mockReset();
  });

  it("is null for anyone but the owner", () => {
    expect(render("m1", null)).toBeNull();
  });

  it("says where it can be found once made public", async () => {
    await toggleFrom(false);
    expect(mockUpdate).toHaveBeenCalledWith("m1", { is_public: true });
    expect(mockToast.success).toHaveBeenCalledWith("Anyone can find this on Discover now");
    expect(slot.value).toBe(true);
  });

  it("says who can see it once made private", async () => {
    await toggleFrom(true);
    expect(mockUpdate).toHaveBeenCalledWith("m1", { is_public: false });
    expect(mockToast.success).toHaveBeenCalledWith("Only you can see this now");
    expect(slot.value).toBe(false);
  });

  it("puts the switch back and says so when the save fails", async () => {
    mockUpdate.mockRejectedValue(new Error("nope"));
    await toggleFrom(false);
    expect(mockToast.success).not.toHaveBeenCalled();
    expect(mockToast.error).toHaveBeenCalledWith("Couldn't update visibility");
    expect(slot.value).toBe(false);
  });
});
