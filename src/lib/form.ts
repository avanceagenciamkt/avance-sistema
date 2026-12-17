/**
 * O React 19 limpa o formulário depois de cada Server Action. Em caso de erro, a ação
 * devolve os valores digitados e os campos usam isso como defaultValue, para a pessoa
 * não ter que digitar tudo de novo.
 */
export type FormValues = Record<string, string>;

export function formValues(form: FormData): FormValues {
  const out: FormValues = {};
  for (const [k, v] of form.entries()) {
    if (typeof v === "string" && !k.startsWith("$ACTION")) out[k] = v;
  }
  return out;
}
