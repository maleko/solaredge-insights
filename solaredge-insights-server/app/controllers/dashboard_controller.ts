import type { HttpContext } from '@adonisjs/core/http';
import app from '@adonisjs/core/services/app';

export default class DashboardController {
  page({ response }: HttpContext) {
    response.header('Content-Security-Policy', "default-src 'self'; img-src data:; style-src 'self' 'unsafe-inline'");
    response.header('Cache-Control', 'no-cache');
    response.download(app.makePath('resources/dashboard/index.html'));
  }

  script({ response }: HttpContext) {
    response.header('Cache-Control', 'no-cache');
    response.download(app.makePath('resources/dashboard/dashboard.js'));
  }
}
