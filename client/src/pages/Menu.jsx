import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../hooks/useApp';
import useApi from '../hooks/useApi';
import api from '../services/api';
import { toMenuItem } from '../services/adapters';
import useMenuFilters from '../hooks/useMenuFilters';
import MenuFilters from '../components/MenuFilters';
import MenuCard from '../components/MenuCard';
import AsyncState from '../components/AsyncState';
import { CATEGORIES } from '../data/menuData';

/** The page's sort options translated into the API's sort + order parameters. */
const SORT_BY_FILTER = {
  default: { sort: 'category', order: 'asc' },
  name: { sort: 'name', order: 'asc' },
  'price-asc': { sort: 'price', order: 'asc' },
  'price-desc': { sort: 'price', order: 'desc' },
  popular: { sort: 'popularity', order: 'desc' },
};

export default function Menu() {
  const { addToCart, notify, favouriteIds, toggleFavourite, user } = useApp();

  // The hook owns the filter controls; the results themselves now come from the server.
  const { filters, setFilter, toggleDietary, resetFilters, activeFilterCount } = useMenuFilters();

  /**
   * Filter controls -> query parameters, so MySQL does the filtering, the sorting and the counting.
   * Nothing is loaded "then filtered in JavaScript": with a real menu that would mean shipping every
   * dish to the browser for every keystroke.
   */
  const query = useMemo(() => {
    const params = { limit: 100, ...(SORT_BY_FILTER[filters.sort] ?? SORT_BY_FILTER.default) };
    if (filters.search.trim()) params.search = filters.search.trim();
    if (filters.category !== 'all') params.category = filters.category;
    if (filters.dietary.length > 0) params.dietary = filters.dietary.join(',');
    if (filters.minPrice !== '') params.minPrice = filters.minPrice;
    if (filters.maxPrice !== '') params.maxPrice = filters.maxPrice;
    if (filters.availableOnly) params.available = 'true';
    return params;
  }, [filters]);

  const { data, loading, error, reload } = useApi(
    ({ signal }) =>
      api
        .get('/menu', { query, signal })
        .then((payload) => ({ items: (payload.items ?? []).map(toMenuItem), total: Number(payload.total ?? 0) })),
    // The query object is rebuilt on every filter change; stringify gives the hook a stable dependency.
    [JSON.stringify(query)],
  );

  // Favourites are per account, so that one filter is applied here rather than in SQL.
  const items = data?.items ?? [];
  const results = filters.favouritesOnly ? items.filter((item) => favouriteIds.includes(item.id)) : items;

  const handleAdd = (item) => {
    addToCart(item);
    notify(`${item.name} added to your cart.`);
  };

  const handleToggleFavourite = async (id) => {
    if (!user) return;
    try {
      await toggleFavourite(id);
    } catch (toggleError) {
      notify(toggleError.message, 'error');
    }
  };

  // Grouping keeps the menu readable; a section is only rendered when it has results.
  const grouped = CATEGORIES.map((category) => ({
    category,
    items: results.filter((item) => item.category === category.id),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="container page">
      <div className="page-header">
        <div>
          <h1>Our menu</h1>
          <p>
            Starters, mains, desserts and beverages with descriptions, ingredients and allergen-style
            tags. Filters, search, sorting and the total are computed by the API — try one and watch the
            request change.
          </p>
        </div>
        {!user && (
          <Link className="btn small" to="/account">
            Sign in to save favourites
          </Link>
        )}
      </div>

      <MenuFilters
        filters={filters}
        setFilter={setFilter}
        toggleDietary={toggleDietary}
        resetFilters={resetFilters}
        resultCount={results.length}
        totalCount={data?.total ?? 0}
        activeFilterCount={activeFilterCount}
        showFavouritesToggle={!!user && favouriteIds.length > 0}
      />

      <div style={{ marginTop: '1.5rem' }}>
        <AsyncState
          loading={loading}
          error={error}
          onRetry={reload}
          empty={results.length === 0}
          loadingLabel="Loading dishes from the API…"
          errorLabel="The menu could not be loaded."
          emptyText="No dish matches those filters. Try clearing a filter or searching an ingredient."
        >
          <div style={{ display: 'grid', gap: '1.75rem' }}>
            {grouped.map((group) => (
              <section key={group.category.id}>
                <div className="card-heading">
                  <h2>{group.category.label}</h2>
                  <span className="muted small">{group.items.length} dishes</span>
                </div>
                <div className="grid grid-2">
                  {group.items.map((item) => (
                    <MenuCard
                      key={item.id}
                      item={item}
                      onAdd={handleAdd}
                      showFavourite
                      canSave={!!user}
                      isFavourite={!!user && favouriteIds.includes(item.id)}
                      onToggleFavourite={handleToggleFavourite}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </AsyncState>
      </div>
    </div>
  );
}
