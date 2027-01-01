"""Published TFSA limits shared by the tracker and retirement projections."""

TFSA_DEFAULT_ANNUAL_LIMITS = {
    2009: 5000.0,
    2010: 5000.0,
    2011: 5000.0,
    2012: 5000.0,
    2013: 5500.0,
    2014: 5500.0,
    2015: 10000.0,
    2016: 5500.0,
    2017: 5500.0,
    2018: 5500.0,
    2019: 6000.0,
    2020: 6000.0,
    2021: 6000.0,
    2022: 6000.0,
    2023: 6500.0,
    2024: 7000.0,
    2025: 7000.0,
    2026: 7000.0,
    2027: 7500.0,
}


def tfsa_limit_for_year(year):
    """Keep the latest published dollar limit flat until a new one is added."""
    return TFSA_DEFAULT_ANNUAL_LIMITS[min(year, max(TFSA_DEFAULT_ANNUAL_LIMITS))]
