/**
 * Which home page sections are on, for the menu and footer links. Kept apart
 * from home-page-content.ts so the client menu and footer don't load the home
 * page schema (and zod) on every public page.
 */
export type HomePageSectionVisibility = {
  howItWorks: boolean;
  diagnostic: boolean;
  pricing: boolean;
  whoItsFor: boolean;
  faq: boolean;
};

/** Before the words were editable: the sections that showed, pricing hidden. */
export const DEFAULT_SECTION_VISIBILITY: HomePageSectionVisibility = {
  howItWorks: true,
  diagnostic: false,
  pricing: false,
  whoItsFor: true,
  faq: true,
};
