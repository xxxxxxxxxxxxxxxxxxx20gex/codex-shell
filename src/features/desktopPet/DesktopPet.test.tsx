// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { DesktopPet, PetPlayer, PetSettings, startPet } from "./DesktopPet";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke: vi.fn() }));
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); vi.mocked(invoke).mockReset(); });

it("does not reserve an empty slot without the plugin", async () => {
  vi.mocked(invoke).mockResolvedValueOnce([]);
  await startPet(false);
  expect(render(<DesktopPet />).container.children.length).toBe(0);
});

it("cycles without consecutive duplicates", () => {
  const { container } = render(<PetPlayer clips={["one.gif", "two.gif"]} />);
  const image = container.querySelector("img")!;
  fireEvent.click(screen.getByRole("button"));
  expect(image.getAttribute("src")).toBe("two.gif");
  fireEvent.click(screen.getByRole("button"));
  expect(image.getAttribute("src")).toBe("one.gif");
});

it("moves to a single floating window and disables inline playback", async () => {
  vi.mocked(invoke).mockResolvedValueOnce(["one.gif"]);
  await startPet(false);
  render(<><DesktopPet /><PetSettings /></>);
  fireEvent.click(screen.getByText("桌面悬浮"));
  await waitFor(() => expect(screen.queryByLabelText("切换桌宠动作")).toBeNull());
  expect(invoke).toHaveBeenCalledWith("set_desktop_pet", { visible: true });
  fireEvent.click(screen.getByText("关闭"));
  await waitFor(() => expect(localStorage.getItem("xizhou.desktop-pet")).toBe("off"));
});

it("keeps the inline player if the overlay cannot open", async () => {
  vi.mocked(invoke).mockResolvedValueOnce(["one.gif"]).mockRejectedValueOnce("无法打开");
  await startPet(false);
  render(<><DesktopPet /><PetSettings /></>);
  fireEvent.click(screen.getByText("桌面悬浮"));
  expect((await screen.findByRole("alert")).textContent).toBe("无法打开");
  expect(screen.getByLabelText("切换桌宠动作")).toBeTruthy();
});
