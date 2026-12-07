// Shared budget math — used by the student page, the teacher page, and the server.
// Every number a teacher can change lives in DEFAULT_SETTINGS / SETTINGS_FIELDS.

export const DEFAULT_SETTINGS = {
  class_code: 'SIMS',
  starting_balance: 1000,
  tax_rate: 0,
  utilities_per_sqft: 0.214,
  grocery_budget: 180,
  grocery_mid: 300,
  grocery_expensive: 450,
  meal_out_cost: 20,
  meal_tip_pct: 20,
  car_interest_rate: 4.85,
  car_loan_months: 60,
  insurance_minimum: 65,
  insurance_full: 200,
  gas_price: 3.99,
  mpg: 30,
  repairs_monthly: 50,
  health_low: 39,
  health_mid: 120,
  health_best: 220,
  movie_ticket: 25,
  vet_per_pet: 40,
  pet_food_buys: 7,
  savings_rate: 4,
  car_depreciation: 15,
};

// Labels + grouping for the teacher "Prices & Rates" screen
export const SETTINGS_FIELDS = [
  { group: 'Class', fields: [
    { k: 'class_code', label: 'Class code students log in with', type: 'text' },
    { k: 'starting_balance', label: 'Starting money in the bank (new students)', unit: '$' },
    { k: 'tax_rate', label: 'Income tax taken from paychecks', unit: '%', note: 'Set to 0 to match the original spreadsheet' },
  ]},
  { group: 'Home', fields: [
    { k: 'utilities_per_sqft', label: 'Utilities cost per square foot (monthly)', unit: '$', step: 0.001 },
  ]},
  { group: 'Food', fields: [
    { k: 'grocery_budget', label: 'Groceries per person — Budget', unit: '$' },
    { k: 'grocery_mid', label: 'Groceries per person — Mid', unit: '$' },
    { k: 'grocery_expensive', label: 'Groceries per person — Expensive', unit: '$' },
    { k: 'meal_out_cost', label: 'Cost of one meal out (per person)', unit: '$' },
    { k: 'meal_tip_pct', label: 'Tip added to meals out', unit: '%' },
  ]},
  { group: 'Transportation', fields: [
    { k: 'gas_price', label: 'Price of gas (per gallon)', unit: '$', step: 0.01 },
    { k: 'mpg', label: 'Car fuel economy (miles per gallon)', unit: 'mpg' },
    { k: 'car_interest_rate', label: 'Car loan interest rate (APR)', unit: '%', step: 0.01 },
    { k: 'car_loan_months', label: 'Car loan length', unit: 'months' },
    { k: 'insurance_minimum', label: 'Auto insurance — Minimum (monthly)', unit: '$' },
    { k: 'insurance_full', label: 'Auto insurance — Full coverage (monthly)', unit: '$' },
    { k: 'repairs_monthly', label: 'Repairs / maintenance (monthly, if you own a car)', unit: '$' },
    { k: 'car_depreciation', label: 'Car loses value each year', unit: '%' },
  ]},
  { group: 'Health', fields: [
    { k: 'health_low', label: 'Health insurance per person — Low Cost', unit: '$' },
    { k: 'health_mid', label: 'Health insurance per person — Mid', unit: '$' },
    { k: 'health_best', label: 'Health insurance per person — The Best', unit: '$' },
  ]},
  { group: 'Entertainment & Pets', fields: [
    { k: 'movie_ticket', label: 'Movie theater ticket (per person)', unit: '$' },
    { k: 'vet_per_pet', label: 'Vet cost per pet (monthly)', unit: '$' },
    { k: 'pet_food_buys', label: 'Pet food purchases per pet each month', unit: '×' },
  ]},
  { group: 'Savings', fields: [
    { k: 'savings_rate', label: 'Bank savings interest rate (APY)', unit: '%', step: 0.01, note: 'Used for monthly interest and the projected wealth' },
  ]},
];

export const DEFAULT_BUDGET = {
  family: 1, pets: 0,
  salary: 0, second_job: 0,
  sqft: 0, rent: 0, cable: 0, phone: 0, internet: 0,
  food_type: 'Mid', meals_out: 0,
  car_price: 0, insurance_type: 'Full', miles_week: 0,
  health_type: 'Low Cost', gym: 0,
  clothing: 0, salon: 0, accessories: 0,
  streaming: 0, music: 0, movies: 0, tickets: 0, other: 0,
  pet_food: 0,
};

export const CATEGORY_COLORS = {
  home: '#1F4E8C', food: '#2E9E6B', transport: '#C9A227', health: '#C0504D',
  personal: '#7B5EA7', fun: '#2BA3B8', pet: '#D9822B',
};

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

export function mergeSettings(s) { return { ...DEFAULT_SETTINGS, ...(s || {}) }; }
export function mergeBudget(b) { return { ...DEFAULT_BUDGET, ...(b || {}) }; }

export function carPayment(price, s) {
  const P = num(price), n = Math.max(1, num(s.car_loan_months)), r = num(s.car_interest_rate) / 100 / 12;
  if (P <= 0) return 0;
  return r === 0 ? P / n : (P * r) / (1 - Math.pow(1 + r, -n));
}

export function loanBalance(price, monthsPaid, s) {
  const P = num(price), n = Math.max(1, num(s.car_loan_months)), r = num(s.car_interest_rate) / 100 / 12;
  if (P <= 0 || monthsPaid >= n) return 0;
  const pmt = carPayment(P, s);
  if (r === 0) return Math.max(0, P - pmt * monthsPaid);
  const g = Math.pow(1 + r, monthsPaid);
  return Math.max(0, P * g - pmt * (g - 1) / r);
}

// opts.carPaidOff = true removes the car payment (used for projections)
export function compute(budgetIn, settingsIn, opts = {}) {
  const b = mergeBudget(budgetIn), s = mergeSettings(settingsIn);
  const fam = Math.max(1, Math.round(num(b.family)));
  const pets = Math.max(0, Math.round(num(b.pets)));
  const hasCar = num(b.car_price) > 0;

  const salaryM = num(b.salary) / 12, secondM = num(b.second_job) / 12;
  const gross = salaryM + secondM;
  const tax = gross * num(s.tax_rate) / 100;

  const groceryRate = { Budget: s.grocery_budget, Mid: s.grocery_mid, Expensive: s.grocery_expensive }[b.food_type] ?? s.grocery_mid;
  const healthRate = { 'Low Cost': s.health_low, Mid: s.health_mid, 'The Best': s.health_best }[b.health_type] ?? s.health_low;
  const insRate = b.insurance_type === 'Minimum' ? s.insurance_minimum : s.insurance_full;
  const mealsOut = num(b.meals_out) * num(s.meal_out_cost) * fam * 4 * (1 + num(s.meal_tip_pct) / 100);

  const cats = [
    { key: 'home', name: 'Home', items: [
      ['Rent / Mortgage', num(b.rent)],
      ['Home Utilities', num(b.sqft) * num(s.utilities_per_sqft)],
      ['Cable / Satellite', num(b.cable)],
      ['Phone', num(b.phone)],
      ['Internet', num(b.internet)],
    ]},
    { key: 'food', name: 'Food', items: [
      ['Groceries', num(groceryRate) * fam],
      ['Meals Out', mealsOut],
    ]},
    { key: 'transport', name: 'Transportation', items: [
      ['Car Payment', opts.carPaidOff ? 0 : carPayment(b.car_price, s)],
      ['Auto Insurance', hasCar ? num(insRate) : 0],
      ['Fuel', num(b.miles_week) / Math.max(1, num(s.mpg)) * num(s.gas_price) * 4],
      ['Repairs / Maintenance', hasCar ? num(s.repairs_monthly) : 0],
    ]},
    { key: 'health', name: 'Health', items: [
      ['Health Insurance', num(healthRate) * fam],
      ['Gym Membership', num(b.gym)],
    ]},
    { key: 'personal', name: 'Personal Items', items: [
      ['Clothing', num(b.clothing)],
      ['Salon / Barber', num(b.salon)],
      ['Personal Accessories', num(b.accessories)],
    ]},
    { key: 'fun', name: 'Entertainment', items: [
      ['Streaming Subscriptions', num(b.streaming)],
      ['Music Streaming', num(b.music)],
      ['Movie Theater', num(b.movies) * num(s.movie_ticket) * fam],
      ['Sports / Amusement Parks', num(b.tickets) * fam],
      ['Other', num(b.other)],
    ]},
    { key: 'pet', name: 'Pets', items: [
      ['Veterinarian', num(s.vet_per_pet) * pets],
      ['Pet Food', num(b.pet_food) * num(s.pet_food_buys) * pets],
    ]},
  ].map((c) => {
    const items = c.items.map(([label, monthly]) => ({ label, monthly }));
    return { ...c, color: CATEGORY_COLORS[c.key], items, total: items.reduce((a, i) => a + i.monthly, 0) };
  });

  const expenses = cats.reduce((a, c) => a + c.total, 0);
  const takeHome = gross - tax;
  return {
    income: { salary: salaryM, second: secondM, gross, tax, takeHome },
    categories: cats,
    expenses,
    net: takeHome - expenses,
    carPayment: carPayment(b.car_price, s),
  };
}

export function netWorth(student, budgetIn, settingsIn) {
  const b = mergeBudget(budgetIn), s = mergeSettings(settingsIn);
  const months = num(student.months_closed);
  const price = num(b.car_price);
  const carValue = price * Math.pow(1 - num(s.car_depreciation) / 100, months / 12);
  const loan = loanBalance(price, months, s);
  const bank = num(student.bank_balance);
  return { bank, carValue, loan, assets: bank + carValue, debts: loan, total: bank + carValue - loan };
}

// Month-by-month simulation; car payment stops once the loan is paid off.
export function project(student, budgetIn, settingsIn, yearsList = [5, 10, 15, 20]) {
  const s = mergeSettings(settingsIn);
  const r = num(s.savings_rate) / 100 / 12;
  const loanMonths = Math.max(1, num(s.car_loan_months));
  const withCar = compute(budgetIn, s).net;
  const paidOff = compute(budgetIn, s, { carPaidOff: true }).net;
  let bal = num(student.bank_balance), paid = num(student.months_closed);
  const maxM = Math.max(...yearsList) * 12, out = {};
  for (let m = 1; m <= maxM; m++) {
    bal = bal * (1 + r) + (paid < loanMonths ? withCar : paidOff);
    paid++;
    if (m % 12 === 0 && yearsList.includes(m / 12)) out[m / 12] = bal;
  }
  return yearsList.map((y) => ({ years: y, amount: out[y] }));
}

export const money = (v, cents = false) => {
  const n = num(v);
  return (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
};
