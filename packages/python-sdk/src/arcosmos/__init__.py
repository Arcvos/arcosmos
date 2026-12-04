"""The Arcosmos API from Python.

Its methods mirror the API's routes, its types come from the API's OpenAPI document, and it
returns the API's JSON as sent. `quantity()` and `sky_coord()` turn values into Astropy's types,
keeping each value's uncertainty beside it.

```python
from arcosmos import Arcosmos, quantity, sky_coord

astro = Arcosmos()  # reads ARCOSMOS_API_KEY
proxima = astro.objects.get("Proxima Centauri")["data"]
sky_coord(proxima["position"]).galactic
```
"""

from . import types
from ._client import DEFAULT_BASE_URL, Arcosmos, AsyncArcosmos, Quota, __version__
from ._paging import AsyncPage, AsyncPaged, Page
from ._resources import QuantityLike
from ._values import Asymmetric, ErrorEllipse, Measured, Percentiles, Symmetric, quantity, sky_coord, unit
from .errors import *  # noqa: F403 - the generated error classes, listed in errors.__all__
from .errors import __all__ as _errors

__all__ = [
    "DEFAULT_BASE_URL",
    "Arcosmos",
    "Asymmetric",
    "AsyncArcosmos",
    "AsyncPage",
    "AsyncPaged",
    "ErrorEllipse",
    "Measured",
    "Page",
    "Percentiles",
    "QuantityLike",
    "Quota",
    "Symmetric",
    "__version__",
    "quantity",
    "sky_coord",
    "types",
    "unit",
    *_errors,
]
