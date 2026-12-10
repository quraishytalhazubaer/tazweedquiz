update public.profiles
set gender = 'male'
where gender is null;

update public.submissions
set gender = 'male'
where gender is null;
