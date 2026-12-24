import router from '@adonisjs/core/services/router';

const DashboardController = () => import('#controllers/dashboard_controller');
const InsightsController = () => import('#controllers/insights_controller');
const RunsController = () => import('#controllers/runs_controller');

router.get('/', [DashboardController, 'page']);
router.get('/dashboard.js', [DashboardController, 'script']);
router.get('/insights', [InsightsController, 'show']);

router.post('/runs', [RunsController, 'store']);
router.get('/runs/:id', [RunsController, 'show']);
