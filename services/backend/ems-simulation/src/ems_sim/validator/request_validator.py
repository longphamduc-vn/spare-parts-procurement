"""Request structure validation against API catalog definitions and schemas."""

import logging

from ems_sim.models.definition import ApiDefinition, DatasetReference
from ems_sim.models.protocol import NexacroRequest
from ems_sim.registry.dataset_registry import DatasetRegistry

logger = logging.getLogger(__name__)


class RequestValidator:
    """Validates incoming NexacroRequest objects against API definition contracts."""

    @staticmethod
    def validate(
        api_def: ApiDefinition,
        request: NexacroRequest,
        dataset_registry: DatasetRegistry | None = None,
    ) -> str | None:
        """Validate request parameters and datasets against API definition.

        Returns:
            Error message string if validation fails, or None if valid.
        """
        req_config = api_def.request
        expected_names = [d.name for d in req_config.datasets or []]
        for ds_ref in req_config.datasets or []:
            error = _dataset_error(api_def, request, ds_ref, expected_names, dataset_registry)
            if error:
                return error
        if req_config.params:
            return _context_error(api_def, request, req_config.params)
        return None


def _dataset_error(
    api_def: ApiDefinition,
    request: NexacroRequest,
    ds_ref: DatasetReference,
    expected_names: list[str],
    dataset_registry: DatasetRegistry | None,
) -> str | None:
    """Why a required dataset is missing or does not fit its schema, else None."""
    expected_ds_name = ds_ref.name
    if expected_ds_name not in request.datasets:
        return (
            f"Missing required dataset '{expected_ds_name}' for endpoint '{api_def.endpoint.path}'. "
            f"Expected datasets: {expected_names}"
        )
    ds = request.datasets[expected_ds_name]
    schema = dataset_registry.get(ds_ref.schema_id) if dataset_registry else None

    # A dataset needs ColumnInfo, unless its schema declares no columns.
    no_columns = not ds.cols and (not ds.rows or not isinstance(ds.rows[0], dict))
    if no_columns and not (schema and len(schema.columns) == 0):
        return (
            f"Invalid dataset structure: Dataset '{expected_ds_name}' has no column definitions in ColumnInfo."
        )
    # At least one column must match the schema.
    if schema and schema.columns and not set(schema.column_names).intersection(set(ds.cols)):
        return (
            f"Invalid dataset schema for '{expected_ds_name}': "
            f"none of the provided columns {list(ds.cols)} match expected schema '{schema.id}'."
        )
    return None


def _context_error(api_def: ApiDefinition, request: NexacroRequest, params: list[str]) -> str | None:
    """When the endpoint expects context parameters, at least one of them must be given."""
    expected_context_keys = {"_ems_userId", "_ems_organizationId"}.intersection(set(params))
    if expected_context_keys and not [k for k in expected_context_keys if request.get_param(k)]:
        return (
            f"Missing required context parameters for endpoint '{api_def.endpoint.path}'. "
            f"At least one of {list(expected_context_keys)} must be provided in Parameters."
        )
    return None
