import { SignupForm, type SignupPageQuery } from "./_components/SignupForm";

type SignupPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * The form renders with the page: it used to wait behind a placeholder that
 * read "Syncing secure environment" on a slow phone (QA review 1 m43).
 */
export default async function SignupPage({ searchParams }: SignupPageProps) {
  const params = await searchParams;
  const query: SignupPageQuery = {};
  for (const [key, value] of Object.entries(params)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) query[key] = first;
  }
  return <SignupForm query={query} />;
}
