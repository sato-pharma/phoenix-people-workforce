import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy | Sato Pharma",
};

export default function PrivacyPolicyPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-2xl font-semibold text-text">Privacy Policy — Sato Pharma / Phoenix HR Workforce</h1>
      <p className="mt-1 text-sm text-muted-foreground">Last updated: December 2026</p>

      <p className="mt-6 text-text">
        This policy explains how Sato Pharma Egyptian Pharmaceutical Company (&quot;Sato Pharma,&quot; &quot;we,&quot;
        &quot;us&quot;) handles personal data collected through our recruitment channels, including our WhatsApp
        Business account, careers email inboxes, and the Phoenix HR Workforce platform. It also explains what we keep
        when you comment on Satoslim&apos;s Facebook page or Instagram account.
      </p>

      <h2 className="mt-8 text-lg font-semibold text-text">What we collect</h2>
      <p className="mt-2 text-text">
        When you contact us to apply for a position — via WhatsApp, email, or our careers page — we collect the
        information you provide, including your name, phone number, email address, and the contents of your
        CV/resume (education, work experience, and other details you choose to include).
      </p>

      <h2 className="mt-8 text-lg font-semibold text-text">How we use it</h2>
      <p className="mt-2 text-text">
        This information is used solely to evaluate your candidacy for employment with Sato Pharma, including
        matching you to open positions, contacting you about your application, and internal recruitment
        record-keeping.
      </p>

      <h2 className="mt-8 text-lg font-semibold text-text">Who can access it</h2>
      <p className="mt-2 text-text">
        Access is limited to Sato Pharma&apos;s Talent Acquisition and HR personnel involved in recruitment.
      </p>

      <h2 className="mt-8 text-lg font-semibold text-text">Retention</h2>
      <p className="mt-2 text-text">
        We retain candidate information for as long as reasonably necessary for recruitment purposes and applicable
        record-keeping requirements.
      </p>

      <h2 className="mt-8 text-lg font-semibold text-text">
        Comments on Satoslim&apos;s Facebook page and Instagram account
      </h2>
      <p className="mt-2 text-text">
        Satoslim is a food supplement of Sato Pharma. When you comment on one of its posts or advertisements on Facebook
        or Instagram, Meta gives us the text of your public comment, when you wrote it, a link to it and Meta&apos;s
        identifier for you (on Instagram, your username). We use them only to answer you: if you ask the price, how to
        order or whether it is sold in pharmacies, you may get one private message from us, and other questions go to a member of our team. Only the staff
        who look after these comments can see them.
      </p>
      <p className="mt-2 text-text">
        We keep the comments that ask the price or about pharmacies, and the ones our team must answer. Phone numbers, email addresses and
        @names are taken out of the text we keep. We delete the text and the link after 30 days, or after 90 days if your
        comment went to our team. We delete Meta&apos;s identifier for you after 8 days, or when our team answers you if
        that is later, and after 90 days at the latest. What stays is the comment&apos;s own number, its dates and what was
        done with it, so that nobody is messaged twice.
      </p>
      <p className="mt-2 text-text">
        We do not sell this information, and we do not use it for advertising or recruitment. Three companies handle it
        for us: Supabase stores it, Railway runs our platform, and Anthropic&apos;s language service helps us tell what an
        unclear comment is asking. Anthropic receives the text only, without who wrote it.
      </p>

      <h2 className="mt-8 text-lg font-semibold text-text">Your rights</h2>
      <p className="mt-2 text-text">
        You may contact us at{" "}
        <a href="mailto:info@satopharma.com" className="underline">
          info@satopharma.com
        </a>{" "}
        to request access to, correction of, or deletion of your personal data.
      </p>

      <h2 className="mt-8 text-lg font-semibold text-text">Contact</h2>
      <p className="mt-2 text-text">
        Sato Pharma Egyptian Pharmaceutical Company —{" "}
        <a href="mailto:info@satopharma.com" className="underline">
          info@satopharma.com
        </a>
      </p>
    </main>
  );
}
