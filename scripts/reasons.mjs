/**
 * What each `reason` on a fact means, in words a person can act on. A test checks that every
 * reason the code can give is here.
 */
export const REASONS = {
  // Nothing was said
  hours_not_stated: 'A job does not say how many hours a week it was, so it is counted as full time.',
  pay_not_stated: 'A job does not say it was paid. Unpaid work does not count.',
  authorisation_not_stated: 'A job abroad does not say you were allowed to work there.',
  self_employment_not_stated: 'A job does not say whether you were self-employed, which can change whether it counts.',
  study_not_stated: 'A job does not say whether you were studying full time, which can change whether it counts.',
  occupation_not_stated: 'A job has no occupation code, so it is left out and your years are a minimum.',
  country_not_stated: 'A job does not say which country it was in, so it is left out and your years are a minimum.',
  completion_not_stated: 'A credential has no completion date, so it could be finished or not.',
  no_expected_date: 'A credential you have not finished has no expected date, so its level is never counted, now or later. Add the date you expect to finish and mark it planned.',
  assessment_not_stated: 'A foreign credential has no assessment report yet. It is counted as if the report will agree with the level you gave.',
  date_not_stated: 'A test result has no date, so nobody can tell whether it is still valid.',
  score_not_stated: 'A test result has a score missing.',
  score_column_not_stated: 'A TEF Canada result does not say which column of the certificate its scores come from.',
  first_language_not_chosen: 'You have results in English and French and have not said which is your first official language. The stronger one is put first. The other order can score differently.',
  amount_in_cad_not_stated: 'Your savings are in another currency and the profile has no exchange rate.',
  amount_in_eur_not_stated: 'Your savings are in another currency and the profile has no exchange rate for the euro.',
  family_size_not_stated: 'The profile does not say how many people are in your family.',
  details_not_stated: 'An entry is missing a detail that decides whether it counts.',

  recognition_not_stated: 'A qualification does not say whether Germany recognises it. The recognition portal, or the anabin database for degrees, can tell you.',
  home_recognition_not_stated: 'A qualification does not say whether the state where you earned it recognises it officially.',
  lawful_stay_not_stated: 'A stay does not say whether it was lawful.',
  chamber_certificate_not_stated: 'Training that is not recognised where you did it can still count when a German chamber of commerce abroad issued the certificate. The profile does not say.',
  equal_to_degree_not_stated: 'A recognised programme of three years or more is not a degree, and can be officially equal to one. The profile does not say. The decision on recognition does.',
  occupation_of_study_not_stated: 'A qualification does not say which occupation it leads to.',
  relation_not_stated: 'A job does not say whether it has to do with your qualification. It is counted as if it does.',
  relation_to_which_qualification: 'You have more than one qualification that counts, and a job does not say which one it fits. It is counted from the first.',
  cefr_level_not_stated: 'A test result does not say its level from A1 to C2. Look on the certificate. Test scores are not converted here.',
  test_language_not_stated: 'A test does not say which language it is for.',
  amount_not_published: 'The official amount for this year is not in the tool. It changes every 1 January.',

  salary_not_stated: 'A job offer does not say what it pays.',
  salary_in_eur_not_stated: 'A job offer pays in another currency and the profile has no exchange rate for the euro.',
  contract_length_not_stated: 'A job offer does not say how long the contract runs, or that it is permanent.',
  offer_fit_not_stated: 'A job offer does not say whether the job fits your qualification.',
  offer_occupation_not_stated: 'A job offer has no occupation code.',

  // Runs out
  recent_degree_runs_out: 'The lower salary for a recent degree ends three years after the date on the certificate.',

  // Not valid on the date
  expired: 'A test result is too old to count on this date.',
  not_taken_yet: 'A test has a date in the future, so it does not count yet.',
  not_completed: 'No credential is finished on this date.',
  assessment_expired: 'A credential assessment is too old to count on this date. A new one would count again.',
  assessment_not_done_yet: 'A credential assessment has a date in the future, so it does not count yet.',
  no_accepted_test: 'No result from a test this country accepts.',
  test_not_recognised: 'A test name is not one this country accepts. Check the spelling, or add its language if it is for another country.',

  // The official text leaves it open
  self_employment_unclear: 'The official text does not say whether self-employed work counts here. It is left out, so your years are a minimum. A licensed adviser can tell you how it is treated.',
  special_rule_not_covered: 'Your occupation has special rules this tool does not cover.',
  student_work_continuity: 'Work while studying counts only without gaps, and a job shorter than a year cannot show that.',
  part_time_unclear: 'The official text asks for full-time work and does not say whether part-time jobs add up to it.',

  self_employment_not_addressed: 'The official text does not mention self-employed work here. It is counted, and the authority may see it differently.',
  part_time_not_addressed: 'Part-time work is counted by its hours here. The authority can count it in full when it was your main work, and may leave it out when it was not.',
  unpaid_work_unclear: 'The official text does not say whether unpaid work counts here. It is left out, so your years are a minimum.',

  funds_below_a_year: 'Your savings do not cover a full year at the official monthly amount. Pay from a part-time job, a shorter stay or a declaration from a sponsor can make up the difference, so this stays open.',
  living_costs_one_person: 'The official monthly amount is for one person living alone. With a family the authority can ask for more, and the tool has no official figure for that.',
  partner_card_not_checked: 'A husband, wife or registered partner who meets the conditions and applies together with you would add a point. The tool does not check their case. Two people with five points each cannot both use it.',

  // Decided by someone else, or moving
  officer_decides: 'An immigration officer decides whether a job offer is genuine.',
  study_conditions_not_checked: 'A credential from this country also has to meet conditions the profile does not ask about.',
  salary_exchange_rate: 'The salary in an offer was converted with the exchange rate in your profile, which moves.',
  agency_judges_level: 'The Federal Employment Agency judges whether your IT work was at the level of a degree.',
  exchange_rate: 'Your savings were converted with the exchange rate in your profile, which moves.',
};
