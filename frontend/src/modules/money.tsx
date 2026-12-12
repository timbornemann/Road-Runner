import { useId } from 'react'
import { Field, moneyLabel } from './ui'
import '../form-fields.css'

export type PaymentValue = { amount: string; currency: string; rate: string }
export function paymentValue(
  base: string,
  amount?: number | null,
  currency?: string | null,
  rate?: number | null,
): PaymentValue {
  return { amount: amount == null ? '' : String(amount), currency: currency || base, rate: String(rate || 1) }
}
export function paymentBody(value: PaymentValue, base: string) {
  return {
    amount: Number(value.amount),
    currency: value.currency.toUpperCase(),
    exchange_rate: value.currency.toUpperCase() === base ? 1 : Number(value.rate),
  }
}
const commonCurrencies = [
  'EUR',
  'USD',
  'GBP',
  'CHF',
  'NOK',
  'SEK',
  'DKK',
  'ISK',
  'PLN',
  'CZK',
  'HUF',
  'RON',
  'BGN',
  'TRY',
  'CAD',
  'AUD',
  'JPY',
  'NZD',
]
export function MoneyFields({
  value,
  base,
  onChange,
  label = 'Betrag',
  optional = false,
}: {
  value: PaymentValue
  base: string
  onChange: (v: PaymentValue) => void
  label?: string
  optional?: boolean
}) {
  const currencyList = useId()
  const local = value.currency.toUpperCase()
  const foreign = local !== base && /^[A-Z]{3}$/.test(local)
  return (
    <div className="rr-amount-pair wide">
      <Field label={label}>
        <input
          type="number"
          min={optional ? '0' : '0.01'}
          step="0.01"
          inputMode="decimal"
          required={!optional}
          placeholder="0,00"
          value={value.amount}
          onFocus={event => event.target.select()}
          onChange={(e) => onChange({ ...value, amount: e.target.value })}
        />
      </Field>
      <Field label="Währung">
        <input
          list={currencyList}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          required
          pattern="[A-Z]{3}"
          title="Dreistelliger Währungscode, z. B. EUR"
          maxLength={3}
          value={value.currency}
          onFocus={event => event.target.select()}
          onChange={(e) => {
            const currency = e.target.value.toUpperCase()
            if (currency !== local) onChange({ ...value, currency, rate: currency === base ? '1' : '' })
          }}
        />
        <datalist id={currencyList}>
          {[...new Set([base, ...commonCurrencies])].map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </Field>
      {foreign && (
        <Field
          full
          label={`Wechselkurs · 1 ${local} = … ${base}`}
          hint={
            Number(value.amount) > 0 && Number(value.rate) > 0
              ? `Im Reisebudget · ${moneyLabel(Number(value.amount) * Number(value.rate), base)}`
              : undefined
          }
        >
          <input
            type="number"
            required
            value={value.rate}
            min="0.0000000001"
            max="1000000"
            step="any"
            inputMode="decimal"
            onChange={(e) => onChange({ ...value, rate: e.target.value })}
          />
        </Field>
      )}
    </div>
  )
}
