import { expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { asyncStatus } from "@snapstore/core";
import { ProfilePageInner } from "../features/account/ProfilePage";
import { LoginFormInner } from "../features/auth/LoginForm";

function input(name: string) {
  return { name, ref: vi.fn(), onChange: vi.fn(), onBlur: vi.fn() };
}

it("passes login input and submit events to the supplied callbacks", () => {
  const onLogin = vi.fn();
  const email = input("email");
  const page = render(<LoginFormInner email={email} password={input("password")}
    isLoading={false} error="Try again" onLogin={onLogin} />);
  expect(page.getByText("Try again")).toBeTruthy();
  fireEvent.change(page.getByPlaceholderText("Email"), { target: { value: "a@b.org" } });
  expect(email.onChange).toHaveBeenCalledOnce();
  fireEvent.click(page.getByRole("button", { name: "Login" }));
  expect(onLogin).toHaveBeenCalledOnce();
});

it("displays field errors and hides an older confirmation on a dirty profile", () => {
  const onSave = vi.fn();
  const inputs = {
    name: input("name"), email: input("email"), theme: input("theme"), notifications: input("notifications"),
  };
  const page = render(<MemoryRouter><ProfilePageInner inputs={inputs} isDirty onSave={onSave}
    nameError={["Required"]} emailError={undefined} themeError={undefined}
    submitStatus={{ status: asyncStatus("ready"), error: null }} /></MemoryRouter>);
  expect(page.getByText("Required")).toBeTruthy();
  expect(page.queryByText("Profile updated!")).toBeNull();
  fireEvent.blur(page.getByTestId("profile-name"));
  expect(inputs.name.onBlur).toHaveBeenCalledOnce();
  fireEvent.click(page.getByRole("button", { name: "Save" }));
  expect(onSave).toHaveBeenCalledOnce();
});
