import router from '@adonisjs/core/services/router';

const RunsController = () => import('#controllers/runs_controller');

router.post('/runs', [RunsController, 'store']);
router.get('/runs/:id', [RunsController, 'show']);
