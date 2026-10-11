from rest_framework.pagination import PageNumberPagination


class Paginacion(PageNumberPagination):
    """50 por página; ?page_size= hasta 1000 (selectores que necesitan la lista completa)."""
    page_size_query_param = 'page_size'
    max_page_size = 1000
