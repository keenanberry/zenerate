import Link from "next/link";

export const metadata = {
  title: "Privacy Policy | Zenerate",
};

/**
 * Every claim on this page describes how the code actually behaves -- the
 * cookie list, the absence of analytics, what each provider receives (for
 * error reports, see src/lib/sentry/options.ts). Change the behaviour (add
 * analytics, a new provider, a deletion UI) and this page must change in the
 * same PR.
 */
export default function PrivacyPage() {
  return (
    <>
      <h1>Privacy Policy</h1>
      <p className="text-muted-foreground">Last updated: December 18, 2026</p>

      <p>
        Zenerate is operated by Keenan Berry, an individual based in Missouri,
        United States, who is the controller of your personal data. This
        policy explains what data Zenerate collects, why, who it is shared
        with, and the choices you have. In it, &ldquo;I&rdquo; and
        &ldquo;me&rdquo; refer to the operator. See also the{" "}
        <Link href="/terms">Terms of Service</Link>.
      </p>

      <h2>What I collect</h2>
      <ul>
        <li>
          <strong>Account data:</strong> your email address and, if you
          choose one, a password. The password is stored only as a secure hash
          by the authentication provider; I never see it. You can also sign in
          with a 6-digit code sent to your email address, or with Google.
        </li>
        <li>
          <strong>If you sign in with Google:</strong> Google shares your
          email address, your name and the address of your profile picture.
          The authentication provider keeps them with your account record;
          Zenerate uses only your email address and never shows your name or
          picture. Google learns that you signed in to Zenerate, under
          Google&rsquo;s own privacy policy.
        </li>
        <li>
          <strong>Your profile:</strong> if you fill it in, a display name, a
          short bio and a profile photo. A photo you upload is cropped to a
          small square in your browser before it is sent, so the stored copy
          carries none of the original&rsquo;s metadata, such as where it was
          taken. Before it is stored, the photo is sent to OpenAI&rsquo;s
          moderation model, through Vercel&rsquo;s AI Gateway, for an
          automatic safety check; a photo it refuses is not stored, and the
          refusal is logged with your account id and the reason, never the
          photo. Your profile is private until you make it public; then anyone
          can see your name, photo and bio. The photo is stored at an
          unlisted web address, so someone who already has that address can
          still open it while your profile is private. Replacing or removing
          your photo deletes the stored file, and it stops being shown;
          copies already held in browser or network caches may linger
          briefly.
        </li>
        <li>
          <strong>Your content:</strong> the meditations you make, with their
          scripts, audio, titles, descriptions, tags and settings, the earlier
          versions you keep, whether each meditation is public, and your
          favorites, bookmarks, ratings and collections. Your bookmarks are
          private; a meditation shows only the average of its ratings and how
          many there are.
        </li>
        <li>
          <strong>Cover pictures:</strong> the agent can have a cover picture
          generated for a meditation, from a short description it writes of
          what the picture shows. The picture is stored and shown wherever
          the meditation is: to you, and to anyone once the meditation is
          public. The description is not stored with the meditation; it stays
          in your conversation. Like a profile photo, a cover is stored at an
          unlisted web address, so someone who already has that address can
          open it while the meditation is private. A new cover replaces the
          old one, and deleting the meditation deletes its cover.
        </li>
        <li>
          <strong>Conversations:</strong> your conversations with the
          meditation agent, the chat where you make and revise meditations.
          The messages you send and the agent&rsquo;s replies are stored so
          you can pick a conversation up again.
        </li>
        <li>
          <strong>Voice input:</strong> if you press the microphone in the
          studio and speak, the recording is sent to OpenAI&rsquo;s
          transcription model, through Vercel&rsquo;s AI Gateway, and the text
          comes back into the field for you to read and edit. The recording
          is not stored; only the text you then send is kept, as part of your
          conversation. Each use is counted against a daily limit, with no
          record of what was said.
        </li>
        <li>
          <strong>Plays:</strong> when you are signed in and listen to a
          meditation for 30 seconds, I record which meditation you played and
          when. Signed out, no plays are recorded.
        </li>
        <li>
          <strong>Usage records:</strong> a log of when you generate audio,
          used to enforce usage limits. The daily limit on messages to the
          agent is counted from your stored conversations.
        </li>
        <li>
          <strong>Technical data:</strong> like any website, the servers that
          host Zenerate receive your IP address, browser type and the pages
          you request, which appear in hosting logs.
        </li>
        <li>
          <strong>Error reports:</strong> when something breaks, a report of
          the error is recorded: what failed and where in the code, the page
          address without anything after a &ldquo;?&rdquo;, your browser and
          device type, your account ID if you are signed in, and for a failed
          audio render, which meditation it was. Reports
          never include your email address or IP address, the contents of
          your messages or scripts, or anything else you typed.
        </li>
      </ul>
      <p>
        I do not use analytics, advertising or tracking tools, and I do not
        sell your data or share it for advertising. Error reports are sent
        only when something fails, not as you browse.
      </p>

      <h2>How I use it</h2>
      <ul>
        <li>
          To provide the service: signing you in, generating and storing your
          meditations, and playing them back. This is necessary to perform
          the contract in the <Link href="/terms">Terms</Link>.
        </li>
        <li>
          To keep it running safely: enforcing usage limits, preventing
          abuse, and fixing problems. This is my legitimate interest in
          operating a secure, fair service.
        </li>
        <li>
          To rank the Popular row on Discover, from the plays and favorites of
          signed-in listeners. Your own plays and favorites never count toward
          your own meditations, and no one else can see what you played. This
          is my legitimate interest in helping people find meditations.
        </li>
        <li>
          To contact you about your account, such as confirming your email
          address or telling you about material changes to these policies.
        </li>
      </ul>

      <h2>Service providers that process your data</h2>
      <p>
        Zenerate relies on these companies to run. Each receives only what it
        needs for its part of the service. Their own privacy policies govern
        how they handle data.
      </p>
      <ul>
        <li>
          <strong>Supabase</strong>: database, authentication and file
          storage. Holds your account data, your profile and photo, your content, your conversations,
          generated audio, plays and usage records. (
          <a href="https://supabase.com/privacy">Supabase privacy policy</a>)
        </li>
        <li>
          <strong>Resend</strong>: delivers account emails: sign-in and
          sign-up codes and password resets. Receives your email address. (
          <a href="https://resend.com/legal/privacy-policy">
            Resend privacy policy
          </a>
          )
        </li>
        <li>
          <strong>Vercel</strong>: hosts the website and runs the audio
          processing, and its AI Gateway carries your conversation with the
          agent to Anthropic, cover descriptions to the image model and
          profile photos to OpenAI&rsquo;s moderation check and voice
          recordings to OpenAI&rsquo;s transcription model. Receives
          technical data with every request, your conversation with the agent
          each time it replies, your script while audio is being produced,
          the agent&rsquo;s description of each cover picture, each
          profile photo you upload, and each voice recording. (
          <a href="https://vercel.com/legal/privacy-policy">
            Vercel privacy policy
          </a>
          )
        </li>
        <li>
          <strong>Anthropic</strong>: the AI model behind the meditation
          agent, reached through Vercel&rsquo;s AI Gateway. Receives your
          conversation with the agent, including the scripts it has written,
          each time it generates a reply. (
          <a href="https://www.anthropic.com/legal/privacy">
            Anthropic privacy policy
          </a>
          )
        </li>
        <li>
          <strong>Black Forest Labs</strong>: the image model that makes cover
          pictures, reached through Vercel&rsquo;s AI Gateway. Receives only
          the short description of the picture the agent writes, never your
          messages or script. (
          <a href="https://bfl.ai/legal/privacy-policy">
            Black Forest Labs privacy policy
          </a>
          )
        </li>
        <li>
          <strong>OpenAI</strong>: the moderation model that checks each
          profile photo before it is stored, and the transcription model that
          turns voice input into text, both reached through Vercel&rsquo;s AI
          Gateway. Receives only the photo, or only the recording. OpenAI
          states that it does not use data sent to its API to train its
          models, and that it keeps no logs of moderation requests. (
          <a href="https://openai.com/policies/privacy-policy">
            OpenAI privacy policy
          </a>
          )
        </li>
        <li>
          <strong>ElevenLabs</strong>: converts scripts into spoken audio.
          Receives the text of your script. (
          <a href="https://elevenlabs.io/privacy-policy">
            ElevenLabs privacy policy
          </a>
          )
        </li>
        <li>
          <strong>Cloudflare Turnstile</strong>: checks that a person, not a
          script, is signing in, creating an account or asking for a password
          reset. On those pages, Cloudflare receives your IP address, browser
          and device details and signals of how the page is used, and returns
          a pass that the authentication provider checks. It never receives
          your email address or password, and Zenerate uses it only for this
          check. (
          <a href="https://www.cloudflare.com/turnstile-privacy-policy/">
            Cloudflare Turnstile privacy addendum
          </a>
          )
        </li>
        <li>
          <strong>Google</strong>: only if you choose to sign in with Google.
          Confirms who you are and sends Zenerate the details listed above. (
          <a href="https://policies.google.com/privacy">Google privacy policy</a>)
        </li>
        <li>
          <strong>Sentry</strong>: error tracking, so I hear about failures
          and can fix them. Receives the error reports described above, with
          no message contents. (
          <a href="https://sentry.io/privacy/">Sentry privacy policy</a>)
        </li>
      </ul>
      <p>
        Your email address and password are never sent to Anthropic, Black
        Forest Labs, ElevenLabs or Sentry. Even so, please do not include sensitive personal
        information, such as health details or other people&rsquo;s private
        information, in your messages to the agent.
      </p>
      <p>
        I may also disclose data if required by law, or to protect the rights
        and safety of users or the service.
      </p>

      <h2>Public meditations</h2>
      <p>
        Meditations are private by default. If you make one public, anyone,
        including people without an account, can see and play its title,
        description, tags, script and audio, along with the settings it was
        made with, such as its length, and its cover: the picture made for
        it, or one drawn from those details.
        It may be indexed by search engines. Your conversation with the agent,
        your earlier versions and any revision still in progress stay visible
        only to you. Your email address is never shown. You can make a meditation private again
        at any time, though copies others made or that search engines cached
        while it was public are outside my control.
      </p>

      <h2>Your conversations with the agent</h2>
      <p>
        Only you can see your conversations, even when the meditation one
        made is public. The request you start a conversation with stays in
        the conversation; it is not published with the meditation. Each
        conversation is sent to Anthropic, through Vercel&rsquo;s AI Gateway,
        to generate the agent&rsquo;s replies, as described above.
      </p>
      <p>
        A conversation is kept until you delete it or your account. You can
        delete a conversation yourself at any time, from its studio, or from
        your drafts on the Create page. Deleting a meditation keeps the
        conversation it was made in, so you can make it again.
      </p>

      <h2>Cookies and local storage</h2>
      <p>
        Zenerate uses only what it needs to work, so there is no cookie
        banner:
      </p>
      <ul>
        <li>
          <strong>Authentication cookies</strong> keep you signed in. They are
          set when you sign in and removed when you sign out.
        </li>
        <li>
          <strong>A theme preference</strong> (light or dark) is saved in
          your browser&rsquo;s local storage and never leaves your device.
        </li>
      </ul>

      <h2>How long I keep data</h2>
      <ul>
        <li>
          Account data, content, conversations, plays and usage records are
          kept while your account exists.
        </li>
        <li>
          A meditation you delete is removed from the live database right
          away, together with its audio, its earlier versions and the plays
          it received. Its conversation is kept, as described above, and so
          is the record that its audio was made, which counts toward your
          monthly limit.
        </li>
        <li>
          An earlier version you keep is stored until you replace or delete
          it, or delete the meditation.
        </li>
        <li>
          When your account is deleted, your account data, meditations,
          generated audio (earlier versions included), conversations,
          favorites, bookmarks, ratings, collections, plays and usage records
          are deleted.
        </li>
        <li>
          Backups may contain deleted data for up to 30 days before they are
          removed.
        </li>
        <li>
          Hosting logs are kept by Vercel, and error reports by Sentry, for a
          limited period under their own retention policies.
        </li>
      </ul>

      <h2>Your rights and choices</h2>
      <p>
        Wherever you live, you can ask me to access, correct, export or delete
        your personal data. If you are in the European Economic Area, the
        United Kingdom or another place with similar laws, you also have the
        right to object to or restrict processing, and to lodge a complaint
        with your local data protection authority.
      </p>
      <p>
        To delete your account or make any other request, email{" "}
        <a href="mailto:privacy@zeneratestudio.com">
          privacy@zeneratestudio.com
        </a>{" "}
        from the address on your account. I will respond within 30 days. You
        can delete individual meditations, earlier versions and conversations
        yourself at any time.
      </p>

      <h2>International transfers</h2>
      <p>
        Zenerate is operated from the United States, and its service providers
        may process data in the United States and other countries. Where data
        protection law requires it, transfers rely on the safeguards those
        providers offer, such as Standard Contractual Clauses.
      </p>

      <h2>Security</h2>
      <p>
        Data is encrypted in transit. Each account can reach only its own
        private data, and generated audio is stored privately and served
        through short-lived links. No system is perfectly secure, but I take
        reasonable steps to protect your data and will notify affected users
        of a breach where the law requires.
      </p>

      <h2>Children</h2>
      <p>
        Zenerate is not intended for anyone under 16, and I do not knowingly
        collect data from them. If you believe someone under 16 has created
        an account, contact me and I will delete it.
      </p>

      <h2>Changes to this policy</h2>
      <p>
        I may update this policy. The date at the top shows when it last
        changed. For material changes, I will give notice through the
        service or by email before they take effect.
      </p>

      <h2>Contact</h2>
      <p>
        Keenan Berry, operator of Zenerate:{" "}
        <a href="mailto:privacy@zeneratestudio.com">
          privacy@zeneratestudio.com
        </a>
      </p>
    </>
  );
}
