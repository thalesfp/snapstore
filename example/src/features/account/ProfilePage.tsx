import { Link } from "react-router";
import { connect, type OperationState } from "@snapstore/react";
import { accountStore, demo } from "../../stores";

interface ProfilePageProps {
  inputs: Record<
    "name" | "email" | "notifications" | "theme",
    ReturnType<typeof accountStore.register>
  >;
  onSave(): void;
  isDirty: boolean;
  memoryOnly?: boolean;
  nameError: readonly string[] | undefined;
  emailError: readonly string[] | undefined;
  themeError: readonly string[] | undefined;
  submitStatus: OperationState;
}

export function ProfilePageInner({
  inputs,
  onSave,
  isDirty,
  memoryOnly,
  nameError,
  emailError,
  themeError,
  submitStatus,
}: ProfilePageProps) {
  const isUpdating = submitStatus.status.isLoading;

  function handleSubmit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave();
  }

  return (
    <div className="profile-page">
      <h1>Profile</h1>

      <form className="profile-form" onSubmit={handleSubmit}>
        <label>
          Name
          <input data-testid="profile-name" {...inputs.name} />
          {nameError && <span className="field-error">{nameError[0]}</span>}
        </label>

        <label>
          Email
          <input data-testid="profile-email" {...inputs.email} />
          {emailError && <span className="field-error">{emailError[0]}</span>}
        </label>

        <label className="checkbox-label">
          <input
            type="checkbox"
            data-testid="profile-notifications"
            {...inputs.notifications}
          />
          Receive notifications
        </label>

        <label>
          Theme
          <select data-testid="profile-theme" {...inputs.theme}>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
            <option value="system">System</option>
          </select>
          {themeError && <span className="field-error">{themeError[0]}</span>}
        </label>

        <button className="profile-btn" type="submit" disabled={isUpdating}>
          {isUpdating ? "Saving..." : "Save"}
        </button>

        {submitStatus.error && <span role="alert">{submitStatus.error}</span>}

        {!isDirty && submitStatus.status.isReady && (
          <span role="status" className={memoryOnly ? undefined : "profile-success"}>
            {memoryOnly ? "Profile updated in memory only." : "Profile updated!"}
          </span>
        )}
      </form>

      <Link to="/todos" className="profile-btn profile-back">
        Back to Todos
      </Link>
    </div>
  );
}

export const ProfilePage = connect(ProfilePageInner, {
  stores: { accountStore },

  select: ({ accountStore: form }) => ({
    nameError: form.errors.name,
    emailError: form.errors.email,
    themeError: form.errors.theme,
    isDirty: form.isDirty,
    memoryOnly: demo?.status.get("memoryOnly"),
    submitStatus: form.getStatus("update"),
  }),

  actions: ({ accountStore: form }) => ({
    inputs: {
      name: form.register("name"),
      email: form.register("email"),
      notifications: form.register("notifications"),
      theme: form.register("theme"),
    },
    onSave: () => form.updateProfile(),
  }),

  setup: ({ accountStore }) => accountStore.startProfile(),
  cleanup: ({ accountStore }) => accountStore.reset(),
});
