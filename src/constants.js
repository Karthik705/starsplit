const CATEGORIES = ['food', 'stay', 'travel', 'fun', 'groceries', 'other'];
const CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'JPY', 'CAD', 'AUD', 'SGD', 'THB', 'CHF']; // all have daily ECB rates
const SPLIT_TYPES = ['equal', 'exact', 'percent', 'shares', 'items'];
const COLORS = ['#0a84ff', '#ff9f0a', '#30d158', '#ff375f', '#bf5af2', '#64d2ff', '#ac8e68', '#ff6482']; // iOS system colours
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alikes (0/O, 1/I/L)
const MAX_MEMBERS = 12;

module.exports = { CATEGORIES, CURRENCIES, SPLIT_TYPES, COLORS, CODE_ALPHABET, MAX_MEMBERS };
