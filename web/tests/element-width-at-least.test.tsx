import { act, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { useElementWidthAtLeast } from "@/components/MemoEditor/edit/hooks/useElementWidthAtLeast";

let observers: { callback: ResizeObserverCallback; disconnect: ReturnType<typeof vi.fn> }[] = [];

const stubResizeObserver = () => {
  observers = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      disconnect = vi.fn();
      constructor(callback: ResizeObserverCallback) {
        observers.push({ callback, disconnect: this.disconnect });
      }
      observe() {}
      unobserve() {}
    },
  );
};

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Records every committed value, so the test sees what the first paint would show. */
function Probe({ clientWidth, padding, seen }: { clientWidth: number; padding: number; seen: boolean[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const wide = useElementWidthAtLeast(ref, 560);
  seen.push(wide);
  return (
    <div
      ref={(element) => {
        ref.current = element;
        if (element) {
          Object.defineProperty(element, "clientWidth", { configurable: true, value: clientWidth });
          element.style.paddingLeft = `${padding}px`;
          element.style.paddingRight = `${padding}px`;
        }
      }}
    />
  );
}

describe("useElementWidthAtLeast", () => {
  test("measures before the first paint", () => {
    stubResizeObserver();
    const seen: boolean[] = [];
    render(<Probe clientWidth={700} padding={16} seen={seen} />);
    // The initial render is false; the first value after layout, before paint, is already measured.
    expect(seen.slice(1)).toEqual([true]);
  });

  test("measures the content box, as ResizeObserver does", () => {
    stubResizeObserver();
    const seen: boolean[] = [];
    render(<Probe clientWidth={590} padding={16} seen={seen} />);
    expect(seen.at(-1)).toBe(false);
  });

  test("follows resizes and stops observing on unmount", () => {
    stubResizeObserver();
    const seen: boolean[] = [];
    const { unmount } = render(<Probe clientWidth={700} padding={0} seen={seen} />);
    const [observer] = observers;
    expect(seen.at(-1)).toBe(true);
    act(() => observer.callback([{ contentRect: { width: 400 } } as ResizeObserverEntry], {} as ResizeObserver));
    expect(seen.at(-1)).toBe(false);
    unmount();
    expect(observer.disconnect).toHaveBeenCalled();
  });
});
