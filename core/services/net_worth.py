from decimal import Decimal, InvalidOperation


def validate_breakdown(items):
    """Keep CAD amounts exact and identify each series by kind and name."""
    if not isinstance(items, list):
        raise ValueError("The breakdown must be a list.")
    result = []
    seen = set()
    for item in items:
        if not isinstance(item, dict) or item.get("kind") not in ("asset", "debt"):
            raise ValueError("Choose asset or debt for each item.")
        name = item.get("name")
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 100:
            raise ValueError("Enter an item name of up to 100 characters.")
        name = name.strip()
        identity = (item["kind"], name.casefold())
        if identity in seen:
            raise ValueError("Give each asset or debt a distinct name.")
        seen.add(identity)
        try:
            amount = Decimal(str(item.get("amount")))
            if not amount.is_finite() or not 0 <= amount < 10**14 or amount != amount.quantize(Decimal("0.01")):
                raise InvalidOperation
        except InvalidOperation as exc:
            raise ValueError("Enter a non-negative amount below 100 trillion with up to two decimal places.") from exc
        result.append({"kind": item["kind"], "name": name, "amount": f"{abs(amount):.2f}"})
    return result


def breakdown_total(items):
    total = sum(Decimal(item["amount"]) * (-1 if item["kind"] == "debt" else 1) for item in items)
    if abs(total) >= 10**14:
        raise ValueError("The calculated net worth is outside the supported range.")
    return total
