import { Brand, Footer, ThemeButton } from '../components/Base'
const pages = {
  terms: [
    'Terms of use',
    [
      'Your account',
      'Use a real identity, keep your login secure and respect other members. You are responsible for what you share and must have permission to publish it.',
    ],
    [
      'Your posts',
      'You keep the rights to your work and allow Cloudder to store, resize and display it to the audience you choose. You can delete your posts or close your account in Settings.',
    ],
    [
      'Moderation',
      'Administrators may issue a warning, remove content or suspend accounts that violate the community guidelines. We send warnings and suspension notices even when account updates are off. Reports are reviewed by people. Service may be interrupted for maintenance.',
    ],
  ],
  'privacy-policy': [
    'Privacy policy',
    [
      'What Cloudder stores',
      'We store your account email, login sessions, profile, posts, images, interactions, reports, moderation history and settings using Supabase. Authentication providers process your sign-in when you use them.',
    ],
    [
      'Who can see your activity',
      'Signed-in members can find your name, username, avatar, badges and counts. A private profile restricts your bio and posts to approved followers. Comments are visible to the audience of the post. Administrators can review content and moderators can review reported items. Dislike counts are hidden.',
    ],
    [
      'Controls and retention',
      'Use Settings to change privacy, block accounts, control notifications or delete your account. We keep recent activity records to enforce rate limits, normally for about two days. Reports may remain without the reporter’s account identifier. Unreferenced uploads may remain until storage cleanup. Your device stores session and appearance preferences.',
    ],
  ],
  'community-guidelines': [
    'Community guidelines',
    [
      'Share your own work',
      'Publish human-created text and images only. AI-generated posts, images and comments are prohibited. Spelling correction and image compression are fine.',
    ],
    [
      'Respect people',
      'No harassment, hate speech, impersonation, inappropriate content or disclosure of private information. Avoid misleading claims and harmful links.',
    ],
    [
      'Keep the feed useful',
      'No repetitive low-effort posts, spam, bots or fake engagement. Report concerns using the menu on a post, comment or profile. People review reports, including suspected AI-generated content.',
    ],
  ],
}
export default function Legal({ page }) {
  const [title, ...sections] = pages[page]
  return (
    <main className="legal stack">
      <div className="row between">
        <Brand />
        <ThemeButton />
      </div>
      <h1>{title}</h1>
      {sections.map(([h, p]) => (
        <section key={h}>
          <h2>{h}</h2>
          <p>{p}</p>
        </section>
      ))}
      <Footer />
    </main>
  )
}
