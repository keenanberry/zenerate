import { ChevronLeft } from "lucide-react";
import { LoadingStatus, Skeleton, SkeletonText } from "@/components/skeleton";
import { ThemeChoice } from "@/components/theme-choice";
import { InstallRow } from "@/components/install/install-row";
import { SignOutButton } from "@/components/sign-out-button";
import { siteUrl } from "@/lib/seo/metadata";

/**
 * Account the moment the avatar is tapped. Everything but the profile is the
 * page's own (the theme, the install row and Sign out read nothing from the
 * server);
 * the profile form's labels and help are drawn and its values pulse. The
 * back chevron is drawn but inert: the page's own records where Account was
 * opened from as it mounts, and a copy here would spend that record first.
 */
export default function AccountLoading() {
  return (
    <div className="mx-auto max-w-3xl space-y-10">
      <LoadingStatus />
      <div className="space-y-3">
        <span
          aria-hidden
          className="-ml-2 flex size-10 items-center justify-center text-muted-foreground md:hidden"
        >
          <ChevronLeft className="size-5" />
        </span>
        <div className="space-y-2">
          <h1 className="font-serif text-2xl font-medium tracking-tight">Account</h1>
          <p className="text-muted-foreground">Your profile and settings.</p>
        </div>
      </div>

      <Section
        title="Profile"
        description="How you appear beside your public meditations, if you choose to."
      >
        <div className="rounded-xl border bg-card px-6 py-6 sm:px-8 sm:py-8">
          <ProfileFormOutline />
        </div>
      </Section>

      <Section title="Appearance" description="How Zenerate looks on this device.">
        <div className="rounded-xl border bg-card px-6 py-6 sm:px-8 sm:py-8">
          <ThemeChoice />
        </div>
      </Section>

      <Section
        title="App"
        description="Lock-screen controls and full-screen sessions, from your home screen."
      >
        <InstallRow siteUrl={siteUrl.href} />
      </Section>

      <div className="border-t pt-10">
        <SignOutButton variant="outline" size="default" />
      </div>
    </div>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-6">
      <div className="space-y-2">
        <h2 className="font-serif text-xl font-medium tracking-tight">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

/** ProfileForm's rows at their sizes: the photo, the name and email, the fields. */
function ProfileFormOutline() {
  return (
    <div aria-hidden className="space-y-6">
      <div className="flex items-center gap-4">
        <Skeleton onCard className="size-16 shrink-0 rounded-full" />
        <div className="min-w-0 space-y-2">
          <div>
            <SkeletonText onCard line="h-6" className="h-4 w-32" />
            <SkeletonText onCard line="h-5" className="h-3.5 w-44" />
          </div>
          <Skeleton onCard className="h-8 w-32" />
          {/* The form's hidden file input is the last child there, so the
              button row keeps the stack's 8px under it; this does the same. */}
          <span hidden />
        </div>
      </div>
      <div className="space-y-2">
        <p className="text-sm leading-none font-medium">Display name</p>
        <Skeleton onCard className="h-9 w-full" />
      </div>
      <div className="space-y-2">
        <p className="text-sm leading-none font-medium">Bio</p>
        {/* The placeholder wraps to two lines at phone width. */}
        <Skeleton onCard className="h-[66px] w-full sm:h-16" />
        <SkeletonText onCard line="h-4" className="h-3 w-14" />
      </div>
      <div className="flex items-start justify-between gap-6 border-t pt-6">
        <div className="space-y-1.5">
          <p className="text-sm leading-none font-medium">Public profile</p>
          <p className="max-w-[60ch] text-sm text-muted-foreground">
            Show your name beside the meditations you make public. Your photo and bio
            become public too. Off until you turn it on.
          </p>
        </div>
        <Skeleton onCard className="mt-0.5 h-[1.15rem] w-8 shrink-0 rounded-full" />
      </div>
      <div className="flex justify-end">
        <Skeleton onCard className="h-9 w-28" />
      </div>
    </div>
  );
}
