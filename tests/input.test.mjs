import { expect, test } from "bun:test";
import { InputManager } from "../src/game/input.ts";

function withInput(run) {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const target = new EventTarget();
  Object.defineProperty(globalThis, "window", { configurable: true, value: target });
  const input = new InputManager();
  input.attach();
  const key = (type, code, focused) => {
    const event = new Event(type, { cancelable: true });
    Object.defineProperties(event, { code: { value: code }, target: { value: focused } });
    target.dispatchEvent(event);
    return event;
  };
  try {
    run(input, key);
  } finally {
    input.detach();
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else delete globalThis.window;
  }
}

function control(tagName, role, insideDialog = false) {
  return {
    tagName,
    isContentEditable: false,
    closest(selector) {
      if (insideDialog && selector.split(", ").includes("[role='dialog']")) return this;
      return selector.split(", ").some((part) => part === tagName.toLowerCase() || part === `[role='${role}']`) ? this : null;
    },
  };
}

test("arrow-key driving continues after a camera button takes focus", () => {
  withInput((input, key) => {
    const camera = control("BUTTON");
    expect(key("keydown", "ArrowUp", camera).defaultPrevented).toBe(true);
    expect(input.sample(0.1).throttle).toBe(1);
    key("keydown", "ArrowLeft", camera);
    expect(input.sample(0.1).steer).toBeLessThan(0);
    key("keyup", "ArrowUp", camera);
    key("keyup", "ArrowLeft", camera);
    expect(input.sample(0.1).throttle).toBe(0);
    expect(key("keydown", "Space", camera).defaultPrevented).toBe(false);
    expect(input.sample(0.1).handbrake).toBe(false);
    expect(key("keydown", "Enter", camera).defaultPrevented).toBe(false);
    expect(key("keydown", "Tab", camera).defaultPrevented).toBe(false);
  });
});

test("modal buttons cannot drive an online car and HUD driving resumes after focus leaves", () => {
  withInput((input, key) => {
    const menuButton = control("BUTTON", undefined, true);
    expect(key("keydown", "ArrowUp", menuButton).defaultPrevented).toBe(false);
    expect(key("keydown", "ShiftLeft", menuButton).defaultPrevented).toBe(false);
    expect(input.sample(0.1)).toMatchObject({ throttle: 0, boost: false });
    expect(input.buffered("boost")).toBe(false);
    key("keyup", "ArrowUp", menuButton);
    key("keyup", "ShiftLeft", menuButton);

    const camera = control("BUTTON");
    key("keydown", "ArrowUp", camera);
    key("keydown", "ShiftLeft", camera);
    expect(input.sample(0.1)).toMatchObject({ throttle: 1, boost: true });
    key("keyup", "ArrowUp", camera);
    key("keyup", "ShiftLeft", camera);
    expect(input.sample(0.1)).toMatchObject({ throttle: 0, boost: false });
  });
});

test("typing and slider navigation do not drive the car; focus releases held inputs", () => {
  withInput((input, key) => {
    const slider = control("SPAN", "slider");
    expect(key("keydown", "ArrowUp", slider).defaultPrevented).toBe(false);
    expect(key("keydown", "ArrowRight", slider).defaultPrevented).toBe(false);
    expect(input.sample(0.1)).toMatchObject({ throttle: 0, steer: 0 });
    const chat = control("INPUT");
    key("keydown", "KeyW", chat);
    expect(input.sample(0.1).throttle).toBe(0);
    input.setTouch({ throttle: 1, boost: true });
    const focus = new Event("focusin");
    Object.defineProperty(focus, "target", { value: chat });
    window.dispatchEvent(focus);
    expect(input.sample(0.1)).toMatchObject({ throttle: 0, boost: false });
  });
});
