// Public website information. No account or billing state is changed here.
const support = 'support@nexasremote.com';
const documents = {
  '/about': {
    title: 'About Nexas Remote',
    description: 'Learn about Nexas Remote and our approach to Windows unattended remote support.',
    intro: 'Remote support for the teams that keep Windows computers working.',
    sections: [
      ['What we build', 'Nexas Remote helps IT teams and service providers connect to approved Windows computers, manage enrolled devices and provide one-time browser support.'],
      ['Who it is for', 'IT service providers, printer support teams and businesses managing their own Windows computers. Plan allowances and available tools are listed on our <a href="/pricing">pricing page</a>.'],
      ['Our approach', 'Remote access should be authorized, visible and accountable. Device owners and organizations should understand when remote access is enabled and who is allowed to use it.'],
      ['Contact our team', 'For product questions, demos, billing or support, use our <a href="/contact">contact page</a> or email <a href="mailto:support@nexasremote.com">support@nexasremote.com</a>.']
    ]
  },
  '/privacy': {
    title: 'Privacy policy',
    description: 'How Nexas Remote handles account, device, support and billing information.',
    intro: 'How we handle information when you visit our website or use Nexas Remote.',
    sections: [
      ['Information we process', 'We process account and organization information, contact details, enrolled device identifiers and health information, session and audit metadata, and billing references. Support requests may include details you choose to provide.'],
      ['Remote sessions and files', 'Remote screen content, input and files are processed as needed to provide features you use. Authorized users may enable recording where available; recording settings and retention depend on the workspace configuration. Do not share sensitive information unnecessarily during support.'],
      ['Why we process information', 'We use information to provide and secure the service, authenticate users, manage devices and permissions, deliver support and account messages, process subscriptions, prevent abuse, and comply with applicable obligations.'],
      ['Service providers', 'We use Cloudflare for infrastructure, Razorpay for payment processing, Resend for transactional email, and our business email provider for support. These providers process information needed for their respective services. Payment credentials are entered through the payment provider, not requested by our support team.'],
      ['Storage and retention', 'We retain information as needed to operate accounts, maintain security, resolve disputes and meet applicable obligations. Retention varies by data type and settings. Enquiry records are subject to a 90-day cleanup policy. Recording retention depends on workspace settings.'],
      ['Cookies and browser storage', 'The site and workspace use cookies or browser storage for authentication, session operation and preferences such as theme. Browser settings may affect the operation of these features.'],
      ['Your choices and requests', 'You may contact us to request access, correction or deletion of personal information, or raise privacy concerns. We may need to verify your identity and consider applicable legal requirements before fulfilling a request. Organizations should inform their users about their own remote access practices.'],
      ['Contact and changes', 'Email <a href="mailto:support@nexasremote.com">support@nexasremote.com</a> for privacy questions. We may update this policy as our service changes; the current version will be available on this page.']
    ]
  },
  '/terms': {
    title: 'Terms of service',
    description: 'Service terms for Nexas Remote accounts, authorized remote access, subscriptions and trials.',
    intro: 'These terms describe the use of Nexas Remote and its subscription service.',
    sections: [
      ['Accounts and authorization', 'Use the service only if you can lawfully agree to these terms. If acting for an organization, you must have authority to do so. Secure your credentials and authorize access only to devices you own or have explicit permission to support.'],
      ['Service access and delivery', 'Nexas Remote is delivered digitally through a web workspace and compatible Windows software. No physical shipment is required. Features, devices, technicians and simultaneous sessions are subject to your plan and permissions. Review the <a href="/requirements">system requirements</a>.'],
      ['Trial and subscriptions', 'The public seven-day trial allows up to five devices and does not require AutoPay. Trial access expires unless you choose a paid subscription. The amount, interval, renewal terms and any applicable offer are shown before you authorize payment. Introductory offers are limited to the stated discounted period; subsequent renewals use the disclosed regular price.'],
      ['Payments and cancellation', 'Paid subscriptions are processed through Razorpay. Recurring payments require authorization through the payment flow. Manage subscriptions through your workspace or contact support before the next renewal. See the <a href="/refund-policy">cancellation and refund policy</a> for details.'],
      ['Responsible use', 'Follow the <a href="/acceptable-use">acceptable use policy</a>. Do not misuse remote access, compromise security, interfere with other accounts, or violate applicable law. Access may be restricted to address abuse, security risks or unpaid subscriptions.'],
      ['Availability and changes', 'Internet connections, device configuration and third-party infrastructure can affect availability and performance. We do not promise uninterrupted or error-free access. We may update features and terms; any changes are subject to applicable law and the terms of your subscription.'],
      ['Rights and contact', 'Nothing in these terms removes rights that cannot lawfully be excluded. For service or billing questions contact <a href="mailto:support@nexasremote.com">support@nexasremote.com</a>.']
    ]
  },
  '/refund-policy': {
    title: 'Cancellation and refund policy',
    description: 'Nexas Remote trial, subscription cancellation and refund review policy.',
    intro: 'Clear information about trials, renewals, cancellations and payment issues.',
    sections: [
      ['Free trial', 'The seven-day trial is free, supports up to five devices and does not require AutoPay. It does not automatically turn into a paid subscription. You must choose a paid plan and authorize payment to continue.'],
      ['Cancellation and renewal', 'To stop future recurring payments, manage your subscription in the workspace or contact support before the renewal date. Cancelling renewal does not automatically refund the current paid period. Access is governed by your subscription status and applicable terms.'],
      ['Refund eligibility', 'We review refund requests on a case-by-case basis for duplicate charges, incorrect charges or verified service issues. There is no automatic refund for unused subscription time, including unused time in a monthly or annual plan. Applicable statutory rights remain unaffected.'],
      ['How to request a refund', 'Email <a href="mailto:support@nexasremote.com">support@nexasremote.com</a> with your account email, payment reference, date and an explanation of the issue. Never email your card details, password or payment OTP. We review the available billing and service information and communicate the outcome.'],
      ['Approved refunds', 'Approved refunds are processed through the payment provider. The time for funds to appear depends on the payment method and provider. If you need help with a payment or cancellation, contact support.']
    ]
  },
  '/security': {
    title: 'Security and remote access',
    description: 'Learn how Nexas Remote supports authorized remote access and responsible device management.',
    intro: 'Understand the controls available to your team and the steps you can take to protect remote access.',
    sections: [
      ['Authorized access', 'Unattended access requires device enrollment and approval. One-time browser support is consent-based. Only enroll computers you are authorized to manage, and share installation codes only with the intended recipient.'],
      ['Account and workspace controls', 'Workspace roles, device permissions and plan limits help control access. Session history and audit information help administrators review activity. Available controls depend on plan, role and device configuration.'],
      ['Connection and data handling', 'The web service uses HTTPS. Remote sessions use real-time connection infrastructure; network conditions and device settings affect the connection. See our <a href="/privacy">privacy policy</a> for information about data processing.'],
      ['Protect your workspace', 'Use unique passwords, restrict administrative access, review technicians and enrolled devices, and remove access when it is no longer needed. Keep Windows and the remote agent up to date. Review session records and pause or remove access if you suspect misuse.'],
      ['Report a security issue', 'Email <a href="mailto:support@nexasremote.com">support@nexasremote.com</a> with a description and relevant non-sensitive details. Do not send credentials, installation codes, customer files or private screen content. Do not test against other customers or disrupt the service.']
    ]
  },
  '/acceptable-use': {
    title: 'Acceptable use policy',
    description: 'Rules for safe, authorized and lawful use of Nexas Remote.',
    intro: 'Remote access must be used responsibly and only with proper permission.',
    sections: [
      ['Authorized use only', 'Access only devices you own or have explicit authorization to support. Ensure affected users receive any notices or obtain any consent required by applicable law and your organization.'],
      ['Prohibited activity', 'Do not use Nexas Remote for unauthorized monitoring, covert access, fraud, impersonation, theft, harassment, malware, credential capture or unlawful surveillance. Do not bypass consent, security controls, tenant boundaries or plan restrictions.'],
      ['Protect other users', 'Do not disrupt the platform, probe another customer’s devices or accounts, distribute harmful files, or use the service to violate another person’s rights.'],
      ['Response to abuse', 'We may restrict access while investigating suspected abuse or security incidents and may take appropriate action under the terms and applicable law. Report suspected misuse to <a href="mailto:support@nexasremote.com">support@nexasremote.com</a>.']
    ]
  }
};
export const policyPaths = Object.keys(documents);
export const policyMeta = Object.fromEntries(Object.entries(documents).map(([path, doc]) => [path, [doc.title + ' — Nexas Remote', doc.description]]));
export function policyPage(path) {
  const doc = documents[path];
  if (!doc) return '';
  return '<section class="wrap policy-layout"><article class="policy-document"><a class="text-link" href="/">Home</a><h1>'+doc.title+'</h1><p class="policy-lead">'+doc.intro+'</p>'+doc.sections.map(([title,body])=>'<section><h2>'+title+'</h2><p>'+body+'</p></section>').join('')+'</article><aside class="policy-nav" aria-label="Company and policies"><strong>Company &amp; policies</strong>'+Object.entries(documents).map(([url,item])=>'<a href="'+url+'"'+(url===path?' aria-current="page"':'')+'>'+item.title+'</a>').join('')+'<a href="mailto:'+support+'">Contact support</a></aside></section>';
}
export function policyFooter() {
  return '<nav class="policy-footer" aria-label="Company and policies">'+Object.entries(documents).map(([url,doc])=>'<a href="'+url+'">'+doc.title+'</a>').join('')+'</nav>';
}
export const policyCss = `
.policy-layout{display:grid;grid-template-columns:minmax(0,1fr) 245px;gap:48px;padding-top:72px;padding-bottom:72px;align-items:start}
.policy-document{max-width:780px;min-width:0}.policy-document h1{font-size:clamp(2rem,4vw,3.4rem);line-height:1.12;letter-spacing:-.04em;margin:24px 0 16px}
.policy-lead{font-size:1.15rem;line-height:1.65;margin:0 0 38px}.policy-document section{padding:22px 0;border-top:1px solid color-mix(in srgb,currentColor 15%,transparent)}
.policy-document h2{font-size:1.28rem;line-height:1.35;margin:0 0 10px}.policy-document p{line-height:1.75;overflow-wrap:anywhere}.policy-document section p{margin:0}.policy-document p a,.policy-nav a[aria-current=page]{text-decoration:underline;text-underline-offset:3px}
.policy-nav{display:grid;gap:13px;padding:24px;border:1px solid color-mix(in srgb,currentColor 18%,transparent);border-radius:12px;position:sticky;top:100px}.policy-nav a,.policy-footer a{color:inherit;font-size:.9rem}.policy-footer{display:flex;flex-wrap:wrap;gap:14px 25px;padding:20px 0;border-top:1px solid color-mix(in srgb,currentColor 15%,transparent)}.policy-footer a:hover,.policy-nav a:hover{text-decoration:underline}
@media(max-width:760px){.policy-layout{grid-template-columns:1fr;gap:30px;padding-top:40px;padding-bottom:48px}.policy-nav{position:static}}
`;
