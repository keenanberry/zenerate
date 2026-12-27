// @vitest-environment jsdom
/**
 * Browser translation (Chrome's, Google Translate) moves each text node into a
 * <font> of its own. React still holds the old text node, so putting a swapped
 * icon in front of it throws "Failed to execute 'insertBefore' on 'Node'" and
 * takes the page down to its error boundary.
 */
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { button, cleanup, render, translate } from "@/test/dom";

vi.mock("@/lib/use-is-desktop", () => ({ useIsDesktop: () => true }));
vi.mock("@/lib/meditation/actions", () => ({ getMeditationAudio: async () => ({}) }));

const player = vi.hoisted(() => ({
  state: { isPlaying: false, started: false },
  rerender: () => {},
}));
vi.mock("@/components/use-waveform-player", async () => {
  const { useReducer } = await import("react");
  return {
    formatTime: () => "9:00",
    useWaveformPlayer: () => {
      const [, rerender] = useReducer((n: number) => n + 1, 0);
      player.rerender = rerender;
      return {
        containerRef: { current: null },
        currentTime: 60,
        duration: 600,
        ready: true,
        heard: false,
        play: () => {},
        pause: () => {},
        toggle: () => {},
        seekBy: () => {},
        seekTo: () => {},
        ...player.state,
      };
    },
  };
});

const { SessionPlayer } = await import("./session-player");

async function setPlayer(state: typeof player.state) {
  await act(async () => {
    player.state = state;
    player.rerender();
  });
}

afterEach(async () => {
  await cleanup();
  player.state = { isPlaying: false, started: false };
});

describe("SessionPlayer on a page the browser has translated", () => {
  it("plays, pauses and resumes without crashing, and its label keeps up", async () => {
    const page = await render(
      <SessionPlayer
        audioUrl="/a.mp3"
        waveform={null}
        meditationId="abc-123"
        title="Rain"
        tags={["sleep"]}
        meta="Sleep · 20 min"
        isSignedIn={false}
        hasScript={false}
      />,
    );
    const play = button(page, "Play");
    translate(page);

    await setPlayer({ isPlaying: true, started: true });
    expect(play.textContent).toContain("Playing");

    translate(play);
    await setPlayer({ isPlaying: false, started: true });
    expect(play.textContent).toContain("Resume");
  });
});
