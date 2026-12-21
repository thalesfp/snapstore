import type { HttpClient } from "@snapstore/http";
import { SnapFormStore } from "@snapstore/form";
import { z } from "zod";
import type { User } from "../../shared/types";
import type { AuthStore } from "../auth/AuthStore";

const profileSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: z.string().email("Invalid email"),
  notifications: z.boolean(),
  theme: z.enum(["light", "dark", "system"]),
});

type ProfileValues = z.infer<typeof profileSchema>;

function emptyProfile(): ProfileValues {
  return { name: "", email: "", notifications: false, theme: "system" };
}

export class AccountStore extends SnapFormStore<ProfileValues, "update"> {
  private readonly auth: AuthStore;
  private readonly client: HttpClient;

  private stopLoading?: () => void;
  private page = 0;
  private submitted?: ProfileValues;
  private resetTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(authStore: AuthStore, client: HttpClient) {
    super(profileSchema, emptyProfile(), { validationMode: "onBlur" });

    this.auth = authStore;
    this.client = client;
  }

  private fields({ name, email, notifications, theme }: User) {
    return { name, email, notifications, theme };
  }

  loadProfile(user: User) {
    this.setInitialValues(this.fields(user));
  }

  loadCurrentProfile() {
    const user = this.auth.user;

    if (user) {
      this.loadProfile(user);
    }
  }

  startProfile() {
    this.stopLoading?.();

    if (this.auth.user) {
      this.loadCurrentProfile();
      return;
    }

    this.setInitialValues(emptyProfile());

    // Session restoration may finish after the user starts editing.
    this.stopLoading = this.state.watch(
      () => this.auth.user,
      (user) => {
        if (!user) {
          return;
        }

        this.stopLoading?.();
        this.stopLoading = undefined;

        if (!this.isDirty) {
          this.loadCurrentProfile();
        }
      },
    );
  }

  private clearFeedback() {
    if (this.resetTimer !== null) {
      clearTimeout(this.resetTimer);
      this.resetTimer = null;
    }
  }

  private scheduleFeedbackReset() {
    this.resetTimer = setTimeout(() => {
      this.resetTimer = null;
      this.resetStatus("update");
    }, 2000);
  }

  override reset() {
    this.stopLoading?.();
    this.stopLoading = undefined;
    this.clearFeedback();
    this.page++;

    // This shared store owns the save even when the page leaves.
    if (this.getStatus("update").isLoading) {
      this.setInitialValues({});
      this.clearErrors();
    } else {
      super.reset();
    }
  }

  override destroy() {
    this.stopLoading?.();
    this.page++;
    this.clearFeedback();
    super.destroy();
  }

  updateProfile() {
    const pending = this.getStatus("update").isLoading;

    if (pending && this.submitted === this.values) {
      return;
    }

    this.clearFeedback();

    const values = this.validate();

    if (!values) {
      if (!pending) {
        this.resetStatus("update");
      }

      return;
    }

    const draft = this.values;
    this.submitted = draft;

    const page = this.page;
    const user = this.auth.user;

    return this.runSubmission(
      "update",
      async (context) => {
        let response: { user: User; token: string };

        try {
          response = await this.client.request("/api/account/profile", {
            method: "PATCH",
            body: values,
            signal: context.signal,
          });
        } catch (error) {
          return context.fail(error);
        }

        context.commit(() => {
          if (this.auth.user !== user) {
            this.resetStatus("update");
            return;
          }

          this.auth.acceptSession(response);

          const reopenedWithoutEdits = this.page !== page && !this.isDirty;

          if (this.values === draft || reopenedWithoutEdits) {
            this.loadProfile(response.user);
          } else {
            // Keep the newer draft and compare it against the saved profile.
            this.state.set("initial", this.fields(response.user));
          }
        });
      },
      pending ? "latest" : "ignore",
    ).then((result) => {
      if (this.submitted !== draft || (!result.ok && "reason" in result)) {
        return result;
      }

      this.submitted = undefined;

      if (page !== this.page) {
        this.resetStatus("update");
      } else if (result.ok) {
        this.scheduleFeedbackReset();
      }

      return result;
    });
  }
}
